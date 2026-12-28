import {
  box as b,
  path as p,
  group as g,
  svg,
  repeat,
  ink,
  deep,
  steel,
  mid,
  pale,
  ice,
  orange,
  gold,
} from '../roles/pixels'

export interface Evidence {
  bodyId: string
  playerId?: string
  playerName?: string
  room?: string
  kit?: Kit
}
export interface Kit {
  look: string
  seat: number
  pose?: number
  flip?: boolean
}
declare global {
  function playerColor(i: number): string
  function playerColorById(id: string): string
}
const glass = ['#78e9f6', '#e2ebff', '#ffc051', '#649aff', '#95f3d7', '#ddadff']
const trim = [
  'M6 6V3H10V1H22V3H26V6Z',
  'M3 9V3H8V0H24V3H29V9H25V5H7V9Z',
  'M7 5V0H25V5Z',
  'M3 7V0H6V4H24V0H27V7Z',
  'M2 7V4H7V2H10V0H22V2H25V4H30V7Z',
  'M3 8V-3H8V-1H11V1H14V2H18V1H21V-1H24V-3H29V8Z',
]
const marks = [
  'M3 5h7v2H3Z',
  'M3 3h7v2H3ZM3 7h7v2H3Z',
  'M4 3h5v5H4Z',
  'M2 3h3v2h3v-2h3v3H8v2H5V6H2Z',
  'M5 2h2v8H5ZM2 5h8v2H2Z',
  'M1 2h4v7H1ZM7 2h4v4H9v4H7Z',
]
const colors = (c: string) => (/^#[\da-f]{3,8}$/i.test(c) ? c : '#97d5ec')
const recipeFor = (look: unknown) =>
  typeof look === 'string' && /^[0-5][0-5][0-4][0-5]$/.test(look) ? look : '0000'

function parts(kit: Kit, c: string, broken: boolean) {
  const [cap, eye, tank, badge] = [...recipeFor(kit.look)].map(Number)
  const lens = glass[eye]
  const shell = b(ink, 2, 4, 28, 20, 4) + b(c, 4, 5, 24, 17, 3) +
    b(ice, 8, 5, 9, 1) + b(steel, 6, 21, 20, 2) +
    p(ink, trim[cap]) + b(cap === 4 ? gold : cap === 2 ? ice : c, cap === 5 ? 5 : 9, cap === 5 ? -1 : 2, cap === 5 ? 3 : 14, 4) +
    (cap === 5 ? p(c, 'M5 6V-1H7V1H10V3H13V4H19V3H22V1H25V-1H27V6Z') : '') +
    (cap === 2 ? b('#c83c5f', 15, 1, 2, 5) + b('#c83c5f', 13, 3, 6, 1) : '') +
    (cap === 1 ? b(mid, 4, 3, 3, 4) + b(mid, 25, 3, 3, 4) : '') +
    (cap === 3 ? b(orange, 3, 7, 3, 5) + b(orange, 26, 7, 3, 5) : '')
  const lensDetail = [
    b(ice, 10, 10, 9, 2), b(ice, 9, 10, 5, 3) + b(ice, 21, 10, 3, 3),
    b(ink, 15, 9, 2, 8) + b(ice, 9, 11, 5, 1),
    b(ice, 9, 10, 3, 5) + b(ice, 21, 10, 3, 2),
    p(ice, 'M19 9h2v3h-3v2h2v3h-2v-3h-3v-2h3Z'),
    repeat(3, (i) => b(ink, 12 + i * 5, 9, 2, 8)),
  ][eye]
  const lid = shell + b(ink, 5, 7, 23, 13, 3) +
    b(steel, 7, 8, 19, 10, 2) + b(lens, 8, 9, 18, 8, 2) +
    b('#122953', 8, 15, 15, 2, 1) + lensDetail +
    b(ink, 1, 11, 5, 8, 1) + b(mid, 2, 12, 3, 4) +
    b(ink, 27, 11, 4, 7, 1) + b(c, 28, 13, 2, 3) +
    (broken ? p(ink, 'M21 8h2v4h-3v2h2v4h-2v-3h-3v-3h3v-2h1Z') : '')
  const side = shell + b(ink, 14, 8, 16, 13, 2) +
    b(lens, 17, 10, 11, 8, 1) + b(ice, 19, 11, 5, 1) +
    (eye === 5 ? repeat(2, i => b(ink, 20+i*4, 10, 2, 8)) : b(deep, 18+eye%3, 16, 5, 2)) +
    b(ink, 5, 10, 10, 10, 2) + b(mid, 7, 12, 6, 6, 1) +
    b(steel, 9, 13, 2, 4) + b(orange, 6, 20, 3, 1)
  const rear = shell + b(ink, 6, 9, 20, 12, 2) + b(steel, 8, 11, 16, 8, 2) +
    b(mid, 10, 12, 12, 2) + repeat(3, i=>b(ink, 10+i*4, 16, 2, 2)) +
    b(lens, 15, 19, 2, 1)
  const w = [13, 17, 16, 14, 18][tank]
  const pack = b(ink, 0, 0, w, 13 + tank, 2) + b(steel, 1, 1, w - 2, 11 + tank, 2) +
    b(pale, 3, 2, w - 6, 2) +
    repeat(tank + 1, (i) => b(tank === 3 ? '#8affbf' : mid, 3 + i * 3, 6, 2, 4)) +
    (tank === 4 ? b(ink, 1, -8, 4, 10) + b(mid, 2, -6, 1, 8) + b(orange, 2, -8, 2, 2) : '') +
    (tank === 0 ? b(ink, 5, 5, 3, 7) + b(ice, 5, 5, 3, 2) : '') +
    (tank === 1 ? b(gold, 4, 11, 9, 2) : '') +
    (tank === 2 ? b(orange, 3, 11, 3, 2) + b(orange, 10, 11, 3, 2) : '')
  const jacket = b(ink, 0, 0, 22, 17, 3) + b(c, 2, 2, 18, 13, 2) +
    b(ice, 3, 3, 4, 1) + b(steel, 17, 4, 3, 7) + b(ink, 3, 11, 16, 3) +
    b(mid, 7, 12, 6, 2) + g('', b(deep, 0, 0, 12, 11, 1) + p(ice, marks[badge]), 5, 1) +
    g('in-led', b(orange, 18, 5, 2, 3))
  return { lid, side, rear, pack, jacket, packWidth:w, cap }
}
// Head, shoulder, pack, heel, second heel, elbow and glove anchors on a 72 x 48 grid.
const stances = [
  [39, 14, 25, 20, 24, 12, 3, 25, 7, 32, 25, 31, 15, 37],
  [36, 18, 24, 19, 26, 12, 5, 19, 8, 31, 44, 32, 54, 37],
  [31, 11, 27, 23, 18, 17, 11, 34, 20, 38, 42, 31, 34, 38],
  [38, 4, 36, 22, 25, 18, 10, 34, 20, 38, 48, 30, 55, 37],
  [38, 16, 24, 21, 25, 15, 3, 23, 4, 34, 40, 31, 60, 37],
  [37, 15, 23, 21, 25, 17, 2, 31, 8, 19, 21, 30, 11, 37],
  [24, 4, 24, 23, 15, 15, 13, 37, 35, 36, 42, 30, 49, 37],
]
function limb(c: string, x: number, y: number, X: number, Y: number) {
  const l = Math.min(x, X),
    w = Math.abs(X - x) + 6,
    t = Math.min(y, Y)
  return (
    b(ink, l, y, w, 8, 2) +
    b(c, l + 2, y + 2, w - 4, 4) +
    b(ink, X, t, 7, Math.abs(y - Y) + 7, 1) +
    b(c, X + 2, t + 2, 3, Math.abs(y - Y) + 3)
  )
}
export function suit(kit: Kit, c: string) {
  c = c === 'inherit' ? 'var(--crew-color)' : colors(c)
  const { lid, side, rear, pack, jacket, packWidth, cap } = parts(kit, c, false)
  const cuff = [steel, pale, gold, ice, mid, orange][cap]
  const boot = (side: string, x: number) => g('boot-' + side,
    b(ink, x, 34, 10, 13, 1) + b(c, x+2, 35, 6, 8) + b(cuff, x+2, 39, 6, 2) +
    b(steel, x+1, 44, 8, 2) + b(ice, x+2, 44, 4, 1))
  const arm = (side: string, x: number) => g('arm-' + side,
    b(ink, x, 24, 8, 13, 2) + b(c, x+1, 25, 6, 6, 1) +
    b(ice, x+2, 26, 3, 1) + b(cuff, x+1, 32, 6, 3) + b(ink, x+2, 35, 4, 1))
  // Stable seat pattern is public; no pattern depends on a role or ability.
  const stripe = Number.isInteger(kit.seat) && kit.seat >= 0 && kit.seat < 15
    ? b(ink, 11, 32, 18, 4) + repeat(4, i=>b((kit.seat+1)&(1<<i) ? ice : mid, 13+i*4, 33, 2, 2))
    : ''
  return svg(40, 50, boot('left', 8) + boot('right', 22) +
    g('suit-upper',
      g('pack-front', g('', pack, 1, 20)) +
      g('', jacket, 9, 21) +
      arm('left', 2) + arm('right', 30) +
      g('back-equipment', pack, Math.floor((40-packWidth)/2), 23) +
      g('helmet-front', lid, 4, 5) +
      g('helmet-side', g('', side, 4, 5)) +
      g('helmet-back', rear, 4, 5) + stripe))
}
export function poseOf(body: Evidence) {
  return body.kit?.pose ?? [...body.bodyId].reduce((v, n) => (v * 31 + n.charCodeAt(0)) % 6, 0)
}
export function fallen(body: Evidence, kneeling = false) {
  const kit = body.kit ?? { seat: -1, look: '0000' }
  const n = kneeling ? 6 : poseOf(body)
  const [hx, hy, x, y, px, py, ax, ay, bx, by, ex, ey, gx, gy] = stances[n] || stances[0]
  const c = kit.seat < 0 ? '#9ab4cb' : colors(playerColor(kit.seat))
  const { lid, rear: rearHelmet, pack, jacket, cap } = parts(kit, c, true)
  const cuff = [steel, pale, gold, ice, mid, orange][cap]
  const boot = (a: number, t: number) =>
    limb(c, x + 2, y + 6, a + 3, t) +
    b(ink, a, t - 1, 7, 10, 1) +
    b(c, a + 1, t, 5, 4) +
    b(cuff, a + 1, t + 4, 5, 2) +
    b(steel, a + 1, t + 6, 5, 2) +
    b(ice, a + 2, t + 6, 3, 1)
  const arm =
    limb(c, x + 9, y + 7, ex, ey) +
    limb(c, ex, ey, gx, gy) +
    b(ink, gx - 1, gy - 1, 10, 8, 2) +
    b(pale, gx + 1, gy, 6, 3) +
    b(cuff, gx + 1, gy + 3, 6, 2) +
    b(orange, gx + 5, gy + 3, 2, 2)
  // Public 4-bit seat marker matches the living suit belt for close-color & grayscale parity.
  const stripe =
    Number.isInteger(kit.seat) && kit.seat >= 0 && kit.seat < 15
      ? b(ink, x + 2, y + 12, 18, 4) +
        repeat(4, (i) => b((kit.seat + 1) & (1 << i) ? ice : mid, x + 4 + i * 4, y + 13, 2, 2))
      : ''
  const rear = n === 1 || n === 5
  const art =
    boot(ax, ay) +
    boot(bx, by) +
    g('', pack, px, py) +
    g('', jacket, x, y) +
    stripe +
    g('', rear ? rearHelmet : lid, hx, hy) +
    arm +
    p(ink, 'M30 32h2v8h10v-2h4v4H30Z') +
    b(orange, 45, 38, 3, 3) +
    g('in-vapour', b(pale, 48, 33, 2, 2) + b(ice, 52, 29, 2, 2))
  return svg(
    72,
    48,
    b('#050e1dc9', 3, 34, 65, 10, 3) +
      `<g transform="${kit.flip ? 'translate(72 0) scale(-1 1)' : 'translate(0 0)'}">${art}</g>` +
      '<path class="body-selection" d="M1 17V5H13M59 5H71V17M1 34V46H13M59 46H71V34"/>',
  )
}
