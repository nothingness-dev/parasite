// All artwork uses local integer coordinates. Only trusted drawing commands enter SVG.
export const ink = '#070e20',
  deep = '#17223d',
  steel = '#354966',
  mid = '#647b94'
export const pale = '#aecbd6',
  ice = '#efffff',
  rust = '#a4432b',
  orange = '#f6833c',
  gold = '#ffd094'
export const light = 'var(--beam)',
  shade = 'var(--tint)',
  core = 'var(--core)'
export const path = (c: string, d: string) => `<path fill="${c}" d="${d}"/>`
export const box = (c: string, x: number, y: number, w: number, h: number, k = 0) =>
  path(
    c,
    k
      ? `M${x + k} ${y}h${w - 2 * k}v${k}h${k}v${h - 2 * k}h-${k}v${k}H${x + k}v-${k}H${x}V${y + k}h${k}Z`
      : `M${x} ${y}h${w}v${h}h-${w}Z`,
  )
export const group = (name: string, art: string, x = 0, y = 0) =>
  `<g class="${name}" transform="translate(${x} ${y})">${art}</g>`
export const repeat = (n: number, draw: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => draw(i)).join('')
export const svg = (w: number, h: number, art: string) =>
  `<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges">${art}</svg>`
export const mirror = (w: number, art: string) =>
  `<g transform="translate(${w} 0) scale(-1 1)">${art}</g>`
export const pulse = (c: string, x: number, y: number) =>
  path(c, `M${x} ${y}h5v-4h3v-4h3v12h2v-6h4v2h5v2h-7v5h-5v-10H${x + 9}v5H${x}Z`)
