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

export function orbit(team: string, reason: string) {
  const mode =
    team === 'humans'
      ? reason === 'All tasks done'
        ? 'power'
        : reason === 'All parasites eliminated'
          ? 'clear'
          : 'rescue'
      : reason === 'Reactor exploded!'
        ? 'fire'
        : 'breach'
  return `<img src="/art/round-horizon.webp" alt="" class="end-${mode}">`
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
export function renderSector(host: HTMLElement, mapId?: string, room?: string) {
  const geometry = (window as Window & { StationMapGeometry?: Geometry }).StationMapGeometry
  const valid = geometry && mapId && Object.hasOwn(geometry.layouts, mapId)
  const layout = valid ? geometry.layouts[mapId] : null
  host.replaceChildren()
  if (!geometry || !layout || !room || !geometry.rooms.includes(room)) {
    host.innerHTML = '<div class="sector-quiet">' + radio() + '<strong>No sector recorded</strong></div>'
    return ''
  }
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
  const rooms = geometry.rooms
    .map((id) => {
      const active = room === id
      const c = active ? gold : '#a3d8e3'
      const accent = active
        ? gold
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
      const wall = active ? '#754323' : dusk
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
        b(active ? orange : mid, -37, -23, 74, 45, 8) +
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
          : '')
      return g(active ? 'sector-pin' : 'sector-room', pod, points[id].x, points[id].y)
    })
    .join('')
  const hub = ring
    ? ''
    : b(ink, 160, 82, 40, 40, 8) +
      b(mid, 163, 85, 34, 34, 6) +
      b(deep, 166, 88, 28, 28, 6) +
      b(teal, 172, 94, 16, 16, 3) +
      b(aqua, 176, 98, 8, 8)
  host.innerHTML = svg(360, 224, edges.map(([a, z]) => tube(a, z)).join('') + hub + rooms)
  for (const id of geometry.rooms) {
    const tag = document.createElement('span')
    tag.textContent = label[id]
    tag.className = 'sector-label' + (id === room ? ' active' : '')
    tag.style.left = points[id].x / 3.6 + '%'
    tag.style.top = (points[id].y + 26) / 2.24 + '%'
    host.append(tag)
  }
  return ring ? 'Outpost Ring' : 'Station Core'
}
