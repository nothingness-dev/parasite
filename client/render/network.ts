import { box, path, svg, ink, ice, steel, orange } from '../roles/pixels'

type Point = { x: number; y: number }
type Graph = Record<string, string[]>

// Only static station links are accepted here. No roster or sensor data.
export function network(points: Record<string, Point>, links: Graph, target: string) {
  const rooms = Object.keys(links).filter((name) => points[name])
  let edges = '',
    nodes = ''
  for (const name of rooms) {
    const { x, y } = points[name]
    for (const next of links[name]) {
      if (next <= name || !rooms.includes(next)) continue
      const end = points[next]
      edges +=
        '<path fill="none" stroke="' +
        ([name, next].includes(target) ? orange : steel) +
        '" stroke-width="2" d="M' +
        x +
        ' ' +
        y +
        'L' +
        end.x +
        ' ' +
        end.y +
        '"/>'
    }
    nodes += box(ink, x - 6, y - 6, 12, 12) + box(name === target ? orange : ice, x - 4, y - 4, 8, 8)
    if (name === target)
      nodes += path(orange, `M${x - 10} ${y - 10}h6v2h-4v4h-2ZM${x + 10} ${y + 10}h-6v-2h4v-4h2Z`)
  }
  return svg(100, 100, edges + nodes)
}
