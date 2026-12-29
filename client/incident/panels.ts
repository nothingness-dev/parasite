import {
  box as b,
  group as g,
  svg,
  repeat,
  ink,
  deep,
  steel,
  mid,
  pale,
  ice,
  gold,
  orange,
  mirror,
} from '../roles/pixels'

const aqua = '#6feeda',
  teal = '#217782',
  dusk = '#233957'
const lugs = (n: number) => repeat(n, (i) => b(ink, 4 + i * 6, 0, 4, 2) + b(mid, 4 + i * 6, 0, 3, 1))

// The handset is idle until a real message arrives.
export function radio() {
  const speaker =
    b(ink, 16, 16, 50, 23, 3) +
    b(mid, 18, 17, 46, 19, 2) +
    b(pale, 21, 17, 37, 1) +
    b(steel, 19, 19, 44, 16, 1) +
    b(ink, 21, 21, 27, 11) +
    b(teal, 22, 22, 25, 9) +
    b(deep, 23, 23, 23, 7) +
    repeat(11, (i) => {
      const n = [1, 2, 4, 2, 1, 3, 7, 5, 2, 3, 1][i]
      return b(aqua, 24 + i * 2, 27 - Math.floor(n / 2), 1, n)
    }) +
    repeat(5, (i) => b(ink, 50 + 2 * i, 22, 1, 8)) +
    b(gold, 22, 33, 3, 1) +
    g('', lugs(3), 24, 33) +
    b(orange, 55, 33, 5, 1)
  const ear =
    b(ink, 11, 11, 11, 23, 2) +
    b(mid, 12, 12, 8, 19, 2) +
    b(steel, 13, 13, 6, 17) +
    b(ink, 15, 16, 4, 12) +
    b(aqua, 16, 18, 2, 8)
  const arcs = repeat(3, (i) =>
    g(
      '',
      b(i === 2 ? teal : aqua, 0, 0, 2, 7 + i * 4) + b(aqua, 2, -2, 2, 2) + b(aqua, 2, 7 + i * 4, 2, 2),
      8 - 4 * i,
      19 - 2 * i,
    ),
  )
  const bubble =
    b(ink, 27, 0, 28, 15, 2) +
    b(ink, 30, 13, 6, 5) +
    b(aqua, 28, 1, 26, 12, 2) +
    b(aqua, 31, 12, 5, 3) +
    b(aqua, 31, 15, 2, 2) +
    repeat(3, (i) => b(ink, 34 + i * 6, 6, 3, 3))
  return svg(
    82,
    42,
    b(ink, 8, 38, 66, 3) +
      arcs +
      mirror(82, arcs) +
      ear +
      mirror(82, ear) +
      speaker +
      b(ink, 58, 4, 2, 13) +
      b(orange, 57, 3, 4, 3) +
      bubble,
  )
}

export type EndingMode = 'power' | 'clear' | 'rescue' | 'fire' | 'breach'

export type SectorMarker = {
  count: number
  types: string[]
}

export type SectorOptions = {
  fromRoom?: string
  eventType?: string
  markers?: Record<string, SectorMarker>
}

export function endingMode(team: string, reason: string): EndingMode {
  return team === 'humans'
    ? reason === 'All tasks done'
      ? 'power'
      : reason === 'All parasites eliminated'
        ? 'clear'
        : 'rescue'
    : reason === 'Reactor exploded!'
      ? 'fire'
      : 'breach'
}

const endingStamp: Record<EndingMode, string> = {
  power: 'POWER RESTORED',
  clear: 'SECTOR CLEARED',
  rescue: 'CREW EVACUATED',
  fire: 'CORE MELTDOWN',
  breach: 'HULL BREACHED',
}

function endingMotif(mode: EndingMode) {
  if (mode === 'power') {
    const cells = repeat(3, (i) => {
      const x = 18 + i * 38
      return (
        b(ink, x, 24, 30, 56, 3) +
        b(mid, x + 2, 26, 26, 52, 2) +
        b(deep, x + 4, 28, 22, 48) +
        repeat(4, (k) => b(k === 0 ? ice : aqua, x + 6, 32 + k * 11, 18, 8)) +
        b(ice, x + 8, 18, 14, 6) +
        b(ink, x + 10, 20, 10, 2)
      )
    })
    return (
      b(ink, 0, 50, 180, 10) +
      b(aqua, 0, 53, 180, 4) +
      b(ice, 0, 54, 180, 2) +
      cells +
      b(ink, 134, 26, 26, 26, 4) +
      b(gold, 137, 29, 20, 20, 2) +
      b(ink, 141, 39, 4, 4) +
      b(ink, 145, 43, 4, 4) +
      b(ink, 149, 35, 4, 8) +
      b(ink, 153, 31, 4, 4)
    )
  }
  if (mode === 'clear') {
    const shield =
      b(ink, 62, 10, 56, 54, 8) +
      b(pale, 66, 14, 48, 46, 6) +
      b(deep, 72, 20, 36, 34, 4) +
      b(ink, 82, 64, 16, 14) +
      b(pale, 84, 62, 12, 12) +
      b(aqua, 86, 64, 8, 8) +
      b(ice, 78, 37, 8, 6) +
      b(ice, 84, 43, 8, 6) +
      b(ice, 90, 31, 8, 14) +
      b(ice, 96, 25, 8, 8)
    const bars =
      repeat(3, (i) => b(ink, 12, 28 + i * 16, 40, 8) + b(steel, 14, 30 + i * 16, 36, 4) + b(aqua, 16, 31 + i * 16, 10, 2)) +
      repeat(3, (i) => b(ink, 128, 28 + i * 16, 40, 8) + b(steel, 130, 30 + i * 16, 36, 4) + b(aqua, 154, 31 + i * 16, 10, 2))
    return bars + shield + b(ice, 60, 12, 60, 2) + b(ice, 60, 84, 60, 2)
  }
  if (mode === 'rescue') {
    const trail =
      b(aqua, 18, 74, 18, 4) +
      b(aqua, 38, 66, 22, 4) +
      b(ice, 62, 56, 24, 5) +
      b(gold, 86, 48, 14, 6)
    const ship =
      b(ink, 96, 26, 56, 28, 6) +
      b(pale, 100, 30, 48, 20, 4) +
      b(ice, 104, 32, 34, 4) +
      b(ink, 124, 34, 14, 10) +
      b(aqua, 126, 36, 10, 6) +
      b(ink, 148, 34, 18, 12, 2) +
      b(ice, 152, 36, 10, 8) +
      b(ink, 106, 20, 16, 8) +
      b(steel, 108, 22, 12, 4) +
      b(ink, 104, 52, 18, 8) +
      b(steel, 106, 54, 14, 4) +
      b(orange, 86, 36, 12, 8) +
      b(ice, 80, 38, 8, 4)
    const pad =
      b(ink, 8, 78, 52, 10) +
      b(steel, 12, 80, 44, 6) +
      repeat(4, (i) => b(i % 2 === 0 ? gold : ink, 16 + i * 10, 82, 6, 2))
    return pad + trail + ship
  }
  if (mode === 'fire') {
    const core =
      b(ink, 58, 28, 28, 50, 4) +
      b(orange, 62, 32, 20, 42) +
      b(gold, 66, 36, 12, 34) +
      b(ink, 94, 24, 28, 54, 4) +
      b(orange, 98, 28, 20, 46) +
      b(gold, 102, 32, 12, 38) +
      b(ice, 84, 34, 12, 38) +
      b(orange, 80, 22, 20, 14) +
      b(gold, 86, 10, 10, 14) +
      b(ice, 88, 4, 6, 8)
    const debris =
      b(ink, 24, 18, 12, 12) +
      b(ice, 26, 20, 8, 8) +
      b(ink, 144, 14, 14, 14) +
      b(gold, 146, 16, 10, 10) +
      b(ink, 36, 48, 14, 10) +
      b(orange, 38, 50, 10, 6) +
      b(ink, 132, 42, 16, 10) +
      b(orange, 134, 44, 12, 6)
    const hazard =
      b(ink, 14, 78, 152, 12) +
      repeat(9, (i) => b(i % 2 === 0 ? ice : ink, 18 + i * 16, 80, 12, 8))
    return core + debris + hazard
  }
  const crack =
    b(ink, 20, 10, 144, 76) +
    b(deep, 24, 14, 136, 68) +
    b(ink, 52, 14, 80, 68) +
    b('#2c101b', 56, 18, 72, 60) +
    b(ice, 64, 18, 12, 20) +
    b(ice, 72, 34, 16, 16) +
    b(pale, 84, 48, 12, 16) +
    b(ice, 92, 60, 14, 18) +
    b('#000000', 110, 18, 16, 60) +
    b(ink, 120, 22, 42, 10) +
    b(orange, 122, 24, 34, 6) +
    b(ink, 114, 42, 48, 12) +
    b(ice, 116, 44, 40, 8) +
    b(ink, 126, 64, 36, 10) +
    b(orange, 128, 66, 28, 6) +
    repeat(3, (i) => b(ice, 28, 22 + i * 20, 18, 10) + b(ink, 32, 25 + i * 20, 10, 4))
  return crack
}

export function orbit(team: string, reason: string) {
  const mode = endingMode(team, reason)
  const motif = `<div class="end-motif end-motif-${mode}" aria-hidden="true">${svg(180, 96, endingMotif(mode))}</div>`
  return `<img src="/art/round-horizon.webp" alt="" class="end-${mode}">${motif}<span class="end-stamp end-stamp-${mode}">${endingStamp[mode]}</span>`
}
type Position = { x: number; y: number }
type Geometry = { rooms: string[]; layouts: Record<string, Record<string, Position>> }
const label: Record<string, string> = {
  Communications: 'Comms',
  Lab: 'Lab',
  Reactor: 'Reactor',
  Security: 'Security',
  MedBay: 'MedBay',
  Storage: 'Storage',
}
const glyph: Record<string, string> = {
  Lab: 'M6 2H14V4H12V9H14V11H16V14H17V18H3V14H4V11H6V9H8V4H6ZM9 5V10H8V12H12V10H11V5Z',
  Reactor: 'M8 1H14V5H12V8H16V10H14V13H12V16H10V19H6V15H8V12H4V10H6V6H8Z',
  Security: 'M2 3H18V15H12V17H15V19H5V17H8V15H2ZM4 5V12H16V5ZM6 7H10V9H8V11H6Z',
  Communications:
    'M2 5H5V9H7V11H13V9H15V5H18V11H16V13H12V16H15V18H5V16H8V13H4V11H2ZM8 2H12V6H11V9H9V6H8Z',
  MedBay: 'M7 2H13V7H18V13H13V18H7V13H2V7H7Z',
  Storage: 'M3 3H17V17H3ZM5 5V8H15V5ZM5 10V15H15V10H12V12H8V10Z',
}
// Use the recorded layout only. Never consult live players or interpolate their positions.
export function renderSector(host: HTMLElement, mapId?: string, room?: string, options?: SectorOptions) {
  const geometry = (window as Window & { StationMapGeometry?: Geometry }).StationMapGeometry
  const valid = geometry && mapId && Object.hasOwn(geometry.layouts, mapId)
  const layout = valid ? geometry.layouts[mapId] : null
  host.replaceChildren()
  if (!geometry || !layout || !room || !geometry.rooms.includes(room)) {
    host.innerHTML = '<div class="sector-quiet">' + radio() + '<strong>No sector recorded</strong></div>'
    return ''
  }
  const fromRoom =
    options?.fromRoom && options.fromRoom !== room && geometry.rooms.includes(options.fromRoom)
      ? options.fromRoom
      : ''
  const markers = options?.markers || {}
  const points: Record<string, Position> = { hub: { x: 180, y: 102 } }
  for (const id of geometry.rooms)
    points[id] = { x: Math.round(18 + layout[id].x * 3.24), y: Math.round(-6 + layout[id].y * 2.25) }
  const ring = mapId === 'outpost_ring'
  const edges = ring
    ? [
        ['Lab', 'Reactor'],
        ['Reactor', 'Security'],
        ['Security', 'Storage'],
        ['Storage', 'MedBay'],
        ['MedBay', 'Communications'],
        ['Communications', 'Lab'],
        ['Security', 'Communications'],
      ]
    : geometry.rooms.map((id) => [id, 'hub'])
  const tube = (from: string, to: string) => {
    const { x, y } = points[from],
      { x: X, y: Y } = points[to]
    const mx = from === 'Security' && to === 'Communications' ? X : Math.round((x + X) / 2)
    const runs = (c: string, h: number) =>
      b(c, Math.min(x, mx) - h, y - h, Math.abs(mx - x) + 2 * h, 2 * h) +
      b(c, mx - h, Math.min(y, Y) - h, 2 * h, Math.abs(Y - y) + 2 * h) +
      b(c, Math.min(X, mx) - h, Y - h, Math.abs(X - mx) + 2 * h, 2 * h)
    return runs(ink, 6) + runs('#42617c', 4) + runs(deep, 3) + runs(teal, 1)
  }
  const link = (() => {
    if (!fromRoom) return ''
    const a = points[fromRoom],
      z = points[room]
    const dashed = options?.eventType === 'vent'
    const dx = z.x - a.x,
      dy = z.y - a.y
    const dist = Math.hypot(dx, dy)
    const steps = Math.max(4, Math.floor(dist / 10))
    let out = ''
    for (let i = 0; i <= steps; i++) {
      if (dashed && i % 2 === 1) continue
      const px = Math.round(a.x + (dx * i) / steps)
      const py = Math.round(a.y + (dy * i) / steps)
      out += b(ink, px - 3, py - 3, 6, 6) + b(dashed ? orange : aqua, px - 2, py - 2, 4, 4)
    }
    const tx = Math.round(a.x + dx * 0.72),
      ty = Math.round(a.y + dy * 0.72)
    out +=
      b(ink, a.x - 6, a.y - 6, 12, 12) +
      b(dashed ? orange : ice, a.x - 4, a.y - 4, 8, 8) +
      b(ink, tx - 5, ty - 5, 10, 10) +
      b(ice, tx - 3, ty - 3, 6, 6)
    return g(`sector-link ${dashed ? 'sector-link-vent' : 'sector-link-move'}`, out)
  })()
  const rooms = geometry.rooms
    .map((id) => {
      const active = room === id
      const origin = fromRoom === id
      const c = active ? gold : origin ? '#6feeda' : '#a3d8e3'
      const accent = active
        ? gold
        : origin
          ? options?.eventType === 'vent'
            ? orange
            : aqua
          : (
              {
                Security: aqua,
                Lab: '#82d1ff',
                MedBay: '#94efc4',
                Reactor: '#ffcf86',
                Communications: '#aeaaff',
                Storage: '#ffab76',
              } as Record<string, string>
            )[id]
      const wall = active ? '#754323' : origin ? '#204252' : dusk
      const siding =
        b(ink, -32, -13, 16, 25, 2) +
        b(steel, -30, -11, 12, 21) +
        repeat(
          3,
          (i) =>
            b(ink, -31, -9 + i * 7, 12, 6) +
            b(i === 1 ? accent : mid, -29, -8 + i * 7, 8, i === 1 ? 3 : 1) +
            b(wall, -29, -4 + i * 7, 8, 1),
        ) +
        b(mid, -31, 12, 14, 3) +
        b(ink, -30, 15, 13, 3) +
        b(accent, -29, 15, 3, 1)
      const pod =
        b(ink, -39, -25, 78, 49, 9) +
        b(active ? orange : origin ? aqua : mid, -37, -23, 74, 45, 8) +
        b(ink, -35, -21, 70, 41, 7) +
        b(wall, -34, -19, 68, 38, 7) +
        b(mid, -25, -19, 50, 1) +
        siding +
        mirror(0, siding) +
        b(ink, -16, -17, 32, 31, 4) +
        b(active ? '#4a2516' : deep, -14, -15, 28, 27, 3) +
        b(c, -9, -20, 18, 2) +
        repeat(
          5,
          (i) => b(ink, -14 + i * 6, 14, 5, 4) + b(i % 2 === 0 ? accent : mid, -13 + i * 6, 15, 3, 1),
        ) +
        `<path fill="${accent}" fill-rule="evenodd" transform="translate(-10 -12)" d="${glyph[id]}"/>` +
        (active
          ? '<path fill="none" stroke="#ffac62" stroke-width="3" d="M-43 -13V-28H-28M28 -28H43V-13M43 13V27H28M-28 27H-43V13"/>'
          : origin
            ? '<path fill="none" stroke="#6feeda" stroke-width="2" d="M-42 -12V-27H-27M27 -27H42V-12M42 12V26H27M-27 26H-42V12"/>'
            : '')
      return g(active ? 'sector-pin' : origin ? 'sector-origin' : 'sector-room', pod, points[id].x, points[id].y)
    })
    .join('')
  const hub = ring
    ? ''
    : b(ink, 160, 82, 40, 40, 8) +
      b(mid, 163, 85, 34, 34, 6) +
      b(deep, 166, 88, 28, 28, 6) +
      b(teal, 172, 94, 16, 16, 3) +
      b(aqua, 176, 98, 8, 8)
  host.innerHTML = svg(360, 224, edges.map(([a, z]) => tube(a, z)).join('') + hub + rooms + link)
  for (const id of geometry.rooms) {
    const tag = document.createElement('span')
    tag.textContent = label[id]
    tag.className = 'sector-label' + (id === room ? ' active' : id === fromRoom ? ' origin' : '')
    tag.style.left = points[id].x / 3.6 + '%'
    tag.style.top = (points[id].y + 26) / 2.24 + '%'
    host.append(tag)
    const info = markers[id]
    if (info?.count > 0) {
      const btn = document.createElement('button')
      btn.type = 'button'
      const lethal = info.types.includes('kill')
      btn.className = 'sector-marker' + (id === room ? ' active' : '') + (lethal ? ' has-kill' : '')
      btn.dataset.room = id
      btn.textContent = String(info.count)
      btn.title = `${label[id]}: ${info.count} recorded event${info.count === 1 ? '' : 's'}`
      btn.setAttribute('aria-label', `${label[id]}: ${info.count} recorded event${info.count === 1 ? '' : 's'}. Jump to event`)
      btn.style.left = (points[id].x + 31) / 3.6 + '%'
      btn.style.top = (points[id].y - 24) / 2.24 + '%'
      host.append(btn)
    }
  }
  return ring ? 'Outpost Ring' : 'Station Core'
}
