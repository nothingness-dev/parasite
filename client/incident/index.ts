import { button } from '../game'
import { box as b, svg, repeat, mid, ice, ink, steel } from '../roles/pixels'
import { fallen, suit, type Kit, type Evidence } from './suit'
import { incident, airlock, nested, scenarios, stamp } from './art'
import { timeline, ending, releaseReplay, stopReplay } from './replay'
import './incident.css'
import { radio, endingMode } from './panels'
type Occupant = {
  id: string
  name: string
  isAlive: boolean
  inTransit?: boolean
  interior?: { to?: { x: number; y: number } }
}
type Rooms = Record<string, Occupant[]>
type MapLayout = Record<string, { x: number; y: number }>
let cut = 0,
  connect = 0,
  morph = 0
let inlineHost: HTMLElement | undefined
let activeAnims: Animation[] = []
let rooms: Rooms = {}
let monitor: HTMLSelectElement | undefined
let scene: HTMLElement | undefined
const fresh = new Set<string>()
const titles = {
  strike: 'Target eliminated',
  blocked: 'Shield held',
  loss: 'Life support offline',
  report: 'Body reported',
  alarm: 'Emergency hearing',
  clean: 'Canister sealed',
}
function clear() {
  clearTimeout(cut)
  clearTimeout(connect)
  clearTimeout(morph)
  cut = connect = morph = 0
  for (const anim of activeAnims) anim.cancel()
  activeAnims = []
  if (inlineHost) {
    inlineHost.classList.remove('is-announcing')
    inlineHost.querySelectorAll<HTMLElement>('.meeting-title, .meeting-sub, .meeting-alert').forEach((el) => {
      el.style.removeProperty('opacity')
      el.style.removeProperty('transform')
    })
    inlineHost = undefined
  }
  document.querySelectorAll('.in-cut').forEach((el) => el.remove())
}
function site(room?: string) {
  const layout = (window as Window & { StationMapGeometry?: { layouts: Record<string, MapLayout> } })
    .StationMapGeometry?.layouts[G.map?.id || '']
  if (!room || !layout?.[room]) return ''
  return svg(
    100,
    100,
    Object.entries(layout)
      .filter(([key, point]) => key !== 'hub' && Number.isFinite(point.x) && Number.isFinite(point.y))
      .map(
        ([key, { x, y }]) =>
          b(key === room ? '#ffb555' : mid, Math.round(x) - 6, Math.round(y) - 5, 12, 10, 2) +
          (key === room ? b(ice, Math.round(x) - 2, Math.round(y) - 2, 4, 4) : ''),
      )
      .join(''),
  )
}
function effect(kind: keyof typeof titles, data: Evidence = { bodyId: '' }) {
  if (document.hidden || G.phase !== (kind === 'report' || kind === 'alarm' ? 'meeting' : 'gameplay'))
    return
  clear()
  const isMeetingInline = kind === 'report' || kind === 'alarm'
  const headerInfo = isMeetingInline
    ? document.querySelector<HTMLElement>('#screen-meeting .meeting-header .meeting-info')
    : null
  const n = kind === 'loss' ? Math.floor(Math.random() * scenarios.length) : 0
  const node = document.createElement('div')
  node.setAttribute('role', 'status')
  node.className = 'in-cut in-' + kind + (headerInfo ? ' in-inline' : '')
  if (kind === 'blocked' && !data.kit) data = { ...data, kit: kitFor(G.playerId) }
  node.innerHTML =
    incident(kind, data, n) + '<div><small></small><strong></strong></div>' + site(data.room)
  const heading = node.querySelector('strong')!
  heading.textContent = titles[kind]
  node.querySelector('small')!.textContent =
    kind === 'loss'
      ? scenarios[n]
      : kind === 'report'
        ? [data.room, data.playerName].filter(Boolean).join(' / ')
        : kind === 'clean'
          ? 'Recovery · 01 / 01'
          : kind === 'blocked'
            ? 'Medic · Intercept'
            : kind === 'alarm'
              ? 'Bulkheads sealed'
              : 'Cooldown active'
  const still =
    prefersReducedMotion() ||
    document.documentElement.dataset.quiet === 'on' ||
    document.documentElement.dataset.moving === 'off'
  if (kind === 'loss')
    connect = window.setTimeout(() => {
      heading.textContent = 'Observer channel connected'
      node.classList.add('in-linked')
    }, 1040)
  if (headerInfo) {
    inlineHost = headerInfo
    headerInfo.classList.add('is-announcing')
    headerInfo.append(node)
    if (!still) {
      activeAnims.push(
        node.animate(
          [
            { opacity: 0, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 220, easing: 'steps(4, end)' },
        ),
      )
      morph = window.setTimeout(() => {
        if (!node.isConnected || !inlineHost) return
        const host = inlineHost
        const outAnim = node.animate(
          [
            { opacity: 1, transform: 'translateY(0)' },
            { opacity: 0, transform: 'translateY(-4px)' },
          ],
          { duration: 280, easing: 'ease-out', fill: 'forwards' },
        )
        activeAnims.push(outAnim)
        host.classList.remove('is-announcing')
        host.querySelectorAll<HTMLElement>('.meeting-title, .meeting-sub, .meeting-alert').forEach((el) => {
          if (el.classList.contains('hidden')) return
          activeAnims.push(
            el.animate(
              [
                { opacity: 0, transform: 'translateY(4px)' },
                { opacity: 1, transform: 'translateY(0)' },
              ],
              { duration: 280, easing: 'ease-out' },
            ),
          )
        })
        cut = window.setTimeout(clear, 300)
      }, 1500)
    } else {
      cut = window.setTimeout(clear, 1500)
    }
    return
  }
  document.body.append(node)
  cut = window.setTimeout(clear, kind === 'loss' ? 1900 : kind === 'strike' ? 900 : 1500)
}
function meeting(data: { scan?: Evidence | null; reason: string }, live = true) {
  const scan = data.scan
  if (scan) {
    const detail = document.querySelector('#meeting-alert')!
    detail.textContent = [scan.playerName, scan.room].filter(Boolean).join(' in ')
    detail.classList.remove('hidden')
    document.querySelector('#meeting-hud-location')!.textContent = scan.room || 'Unknown'
  }
  if (live) effect(data.reason === 'body_reported' ? 'report' : 'alarm', scan ?? undefined)
}
function observe(next: Rooms) {
  rooms = G.isAlive ? {} : next
  if (!monitor?.isConnected || !scene || G.isAlive) return
  const key = monitor.value
  scene.replaceChildren()
  if (!key) return
  const sector = key.startsWith('@')
    ? key.slice(1)
    : Object.keys(rooms).find((r) => rooms[r].some((p) => p.id === key && p.isAlive && !p.inTransit))
  if (!sector) {
    scene.textContent = 'Signal unavailable'
    return
  }
  const members = rooms[sector]?.filter((p) => p.isAlive && !p.inTransit) ?? []
  const sectorBodies = (G.visibleBodies || []).filter((body) => body.room === sector && !body.reported)
  const pilot = members.find((p) => p.id === key)
  const dx = pilot?.interior?.to?.x ?? 696
  const frame = svg(
    180,
    64,
    b(ink, 0, 0, 180, 64) +
      repeat(
        8,
        (i) =>
          b(steel, 6 + i * 22, 3, 20, 56) + b(ink, 7 + i * 22, 4, 18, 54) + b(mid, 8 + i * 22, 6, 16, 1),
      ) +
      sectorBodies
        .map((body) => {
          const pt = body.position ?? { x: 696, y: 348 }
          const x = Math.round((pt.x - dx) * (pilot ? 0.28 : 0.13) + 76),
            y = Math.round(pt.y * 0.062) + 4
          return nested(fallen(body), x, y, 28, 19)
        })
        .join('') +
      members
        .map((m) => {
          const pt = m.interior?.to
          if (!pt) return ''
          const x = Math.round((pt.x - dx) * (pilot ? 0.28 : 0.13) + 81),
            y = Math.round(pt.y * 0.062)
          return nested(suit(kitFor(m.id), playerColorById(m.id)), x, y, 18, 23)
        })
        .join(''),
  )
  scene.innerHTML = frame
  const bodyLabel = sectorBodies.length ? ` · ${sectorBodies.length} ${sectorBodies.length === 1 ? 'body' : 'bodies'}` : ''
  scene.append(sector + ' · ' + (members.map((p) => p.name).join(', ') || 'Empty') + bodyLabel)
}
function kitFor(id: string) {
  const crew = G.players.find((p) => p.id === id) as { look?: string; crewSeat?: number } | undefined
  return {
    seat: crew?.crewSeat ?? Math.max(
      0,
      G.players.findIndex((p) => p.id === id),
    ),
    look: crew?.look || '0000',
  }
}
function ghost(el: HTMLElement) {
  const chip = el.querySelector('.ghost-chip')
  if (chip)
    chip.innerHTML = '<span class="in-ghost">' + suit(kitFor(G.playerId), '#bbaaff') + '</span> Observer'
  const controls = document.createElement('div')
  controls.className = 'in-controls'
  monitor = document.createElement('select')
  monitor.ariaLabel = 'Observer camera'
  monitor.add(new Option('Station view', ''))
  for (const room of Object.keys(G.map?.adjacency || {}))
    monitor.add(new Option('Watch ' + room, '@' + room))
  for (const m of G.players) if (m.id !== G.playerId) monitor.add(new Option('Follow ' + m.name, m.id))
  monitor.onchange = () => observe(rooms)
  scene = document.createElement('div')
  scene.className = 'in-camera'
  const hud = button('Hide HUD', () => {
    const on = el.classList.toggle('in-min')
    hud.textContent = on ? 'Show HUD' : 'Hide HUD'
  })
  hud.classList.add('in-hide')
  controls.append(monitor, button('History', toggleEvidence), button('Ghost chat', toggleChat), hud)
  el.append(controls, scene)
}
function screen(id: string) {
  clear()
  if (id !== 'screen-gameover') {
    releaseReplay()
    document.querySelector('.in-ending')?.remove()
  }
  if (id !== 'screen-results') document.querySelector('.airlock-window')?.remove()
  if (id !== 'screen-game') {
    rooms = {}
    monitor = undefined
    scene = undefined
    fresh.clear()
    document.querySelector('#ghost-banner')?.remove()
  }
  if (['screen-role', 'screen-landing', 'screen-lobby'].includes(id)) {
    for (const selector of [
      '#gameover-results',
      '#meeting-messages',
      '#vote-preview',
      '#meeting-alert',
      '#vote-breakdown',
      '.airlock-window',
    ])
      document.querySelector(selector)?.replaceChildren()
  }
}
function speak(id: string) {
  if (G.phase !== 'meeting') return
  const row = Array.from(document.querySelectorAll<HTMLElement>('.meeting-player')).find(
    (r) => r.dataset.motionKey === id,
  )
  if (row && !prefersReducedMotion())
    row.animate(
      [
        { boxShadow: 'inset 5px 0 #72ffe5', backgroundColor: '#155563' },
        { boxShadow: 'inset 0 0 #72ffe500' },
      ],
      { duration: 1250 },
    )
}
function discover(id: string) {
  if (G.phase === 'gameplay') fresh.add(id)
}
function fall(button: HTMLElement, body: Evidence) {
  const id = body.bodyId
  if (!fresh.delete(id) || prefersReducedMotion()) return
  const pose = button.querySelector('svg')
  if (!pose) return
  const first = document.createElement('span')
  first.className = 'in-buckle'
  first.innerHTML = fallen(body, true)
  button.append(first)
  const timer = pose.animate(
    [
      { opacity: 0, translate: '0 -8px' },
      { opacity: 0, offset: 0.38 },
      { opacity: 1, offset: 0.39, translate: '0 -6px' },
      { opacity: 1, translate: '0 0' },
    ],
    { duration: 440, easing: 'steps(12)' },
  )
  const bend = first.animate([{ translate: '0 -14px' }, { translate: '0 -3px' }], {
    duration: 180,
    easing: 'steps(6)',
  })
  timer.oncancel = bend.oncancel = bend.onfinish = () => first.remove()
  timer.onfinish = () => first.remove()
}
function eject(id: string, kit?: Kit) {
  return airlock(kit ?? kitFor(id))
}
const api = {
  fallen,
  eject,
  discover,
  fall,
  ghost,
  observe,
  screen,
  meeting,
  effect,
  speak,
  timeline,
  releaseReplay,
  ending,
  endingMode,
  stamp,
}
declare global {
  interface Window {
    Incident: typeof api
  }
}
export function installIncident() {
  window.Incident = api
  document.querySelector('.quiet-art')!.innerHTML = radio()
  const stop = () => {
    clear()
    stopReplay()
  }
  socket.on('disconnect', stop)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        G.phase === 'voting' &&
        e.repeat &&
        ['Enter', ' '].includes(e.key) &&
        e.target instanceof HTMLButtonElement
      )
        e.preventDefault()
    },
    true,
  )
}
