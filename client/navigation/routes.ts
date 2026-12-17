import type { Station } from '../game'

type Link = (
  id: string,
  from: string,
  to: string,
  alarm?: string,
) => { duration: number; blocked: boolean }
export type Route = { steps: string[]; ms: number }

// Small weighted graph. Never include role-only vents in public suggestions.
export function routes(
  map: Station,
  origin: string,
  locks: Record<string, boolean>,
  link: Link,
  alarm?: string,
) {
  const best = new Map<string, Route>([[origin, { steps: [], ms: 0 }]])
  const open = new Set([origin])
  while (open.size) {
    const from = [...open].sort((a, b) => best.get(a)!.ms - best.get(b)!.ms)[0]
    open.delete(from)
    const previous = best.get(from)!
    if (locks[from]) continue
    for (const to of map.adjacency[from] ?? []) {
      if (locks[to]) continue
      const edge = link(map.id, from, to, alarm)
      const ms = previous.ms + edge.duration
      if (edge.blocked || ms >= (best.get(to)?.ms ?? Infinity)) continue
      best.set(to, { steps: [...previous.steps, to], ms })
      open.add(to)
    }
  }
  return best
}
