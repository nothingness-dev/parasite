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
  mirror,
} from '../roles/pixels'
import { suit, fallen, type Kit, type Evidence } from './suit'
const mint = '#70ffe1',
  red = '#ff5368',
  wine = '#97264b'
const stars = (width: number, height: number) =>
  repeat(52, (i) =>
    b(i % 3 ? mid : ice, (i * 73) % width, (i * 13 + i * i * 7) % height, i % 8 ? 1 : 2, 1),
  )
const consoleRim =
  b(ink, 0, 0, 128, 56) +
  b(deep, 2, 2, 124, 52, 5) +
  repeat(12, (i) => b(steel, 6 + i * 10, 5, 6, 1) + b(mid, 6 + i * 10, 50, 4, 1))
const scan = g('in-scan', b('#55ffff45', 6, 9, 116, 7) + b(mint, 6, 15, 116, 1))
const filament =
  p(wine, 'M0 29h22v-6h16v-6h12v5h-9v6H29v8H0Z') +
  p(red, 'M3 29h17v-2h12v-2h8v2h-6v2H22v2H3Z') +
  repeat(5, (i) => b('#f6bf98', 13 + i * 6, 33 - i * 2, 2, 4))
const palm = p(pale, 'M1 8h3V1h2v5h2V0h2v6h2V2h2v7h2v5h-3v4H5v-4H1Z')
export const scenarios = [
  'Visor breach',
  'Oxygen cut',
  'Neural infection',
  'Shadow strike',
  'Suit collapse',
  'False reflection',
]
const strikes = [
  g('in-split', b(pale, 45, 15, 4, 14) + b(orange, 44, 21, 6, 2)) +
    p(ice, 'M67 15h2v5h-4v4h3v4h-2v-3h-4v-6h5Z'),
  g(
    'in-torn',
    p(ink, 'M48 29H24v10H8v8h20V34h20Z') +
      b(orange, 43, 28, 5, 7) +
      repeat(4, (i) => b(pale, 32 - i * 6, 22 + i * 3, 2, 2)),
  ),
  repeat(6, (i) =>
    g(
      'in-fault',
      b(i % 2 ? mint : red, 42 + i * 6, 20 + (i % 3) * 3, 4, 2) +
        b(red, 47 + i * 6, 36 - (i % 2) * 5, 2, 2),
    ),
  ),
  g('in-shadow', p('#07081cef', 'M0 13h26V7h8v10h7V3h6v18h5v-9h5v22h-9v7H30v8H0Z')),
  repeat(5, (i) => g('in-power p' + i, b(mint, 49 + i * 7, 35, 4, 3))),
  g('in-hand', palm, 83, 26) +
    g('in-mirror', p('#cbffff', 'M1 3h2V1h1v2h1V0h1v3h1V1h1v3h2v1H8v2H3V6H1Z'), 59, 18),
]
const plate =
  p('#38a491', 'M24 5h29v12h-6v6h6v7h-8v11h-5v6h-5v-6h-5v-9h-6Z') +
  b(mint, 25, 6, 27, 4) +
  b(ice, 28, 11, 3, 19) +
  b(mint, 37, 15, 6, 14) +
  b(mint, 33, 19, 14, 5)
const suction =
  b(ink, 92, 9, 25, 36, 3) +
  b(mid, 94, 11, 21, 31, 2) +
  b(steel, 96, 14, 17, 26) +
  b(mint, 99, 18, 11, 3) +
  repeat(4, (i) => b(ink, 99, 25 + i * 3, 11, 2)) +
  g(
    'in-hose',
    b(ink, 62, 23, 34, 10) +
      repeat(8, (i) => b(mid, 66 + i * 4, 24, 2, 8)) +
      b(ink, 57, 17, 9, 22, 2) +
      b(pale, 58, 19, 2, 18) +
      b(orange, 62, 24, 3, 9),
  ) +
  repeat(9, (i) => g('in-dust p' + (i % 5), b(i % 2 ? gold : mint, 18 + i * 4, 25 + (i % 4) * 3, 2, 2))) +
  p(mid, 'M12 45h9v-2h13v1H22v2H12ZM29 47h12v1H29Z')
export const emergency =
  b(steel, 47, 8, 34, 40, 3) +
  b(ink, 50, 11, 28, 34, 2) +
  b(mid, 61, 15, 6, 28) +
  g('in-lever', b(wine, 45, 12, 38, 12, 2) + b(red, 47, 13, 34, 7) + b(gold, 49, 14, 27, 2))
export function nested(art: string, x: number, y: number, w: number, h: number) {
  return art.replace('<svg ', `<svg x="${x}" y="${y}" width="${w}" height="${h}" `)
}
export function incident(kind: string, data: Evidence, n: number) {
  const kit = data.kit ?? { seat: 0, look: '0000' }
  const pilot = nested(suit(kit, playerColor(kit.seat)), 44, 3, 40, 50)
  const image =
    kind === 'report'
      ? nested(fallen(data), 28, 3, 72, 48) + scan
      : kind === 'alarm'
        ? emergency + scan
        : kind === 'clean'
          ? g('in-residue', nested(fallen(data), 2, 5, 66, 44)) + suction
          : kind === 'blocked'
            ? pilot + g('in-left', plate) + g('in-right', mirror(128, plate))
            : kind === 'strike'
              ? filament + mirror(128, filament) + b(red, 62, 12, 4, 31) + b(ice, 63, 19, 2, 14)
              : g('in-fade', pilot) +
                g('in-lunge', filament) +
                strikes[n] +
                g(
                  'in-glitch',
                  repeat(7, (i) => b(i % 2 ? red : ice, 30 + ((i * 19) % 37), 12 + 5 * i, 32, 1)),
                )
  return svg(128, 56, consoleRim + image)
}
export function airlock(kit: Kit) {
  const rail =
    b(ink, 0, 0, 64, 56) +
    b(steel, 2, 2, 60, 52, 3) +
    b(deep, 5, 5, 55, 46, 2) +
    repeat(6, (i) => b(mid, 7 + i * 8, 7, 5, 3) + b(mid, 7 + i * 8, 46, 5, 3)) +
    b(ink, 42, 13, 20, 30) +
    repeat(5, (i) => b(orange, 45, 15 + i * 6, 15, 3)) +
    b(mint, 61, 1, 2, 54)
  return svg(
    240,
    56,
    b(ink, 0, 0, 240, 56) +
      stars(240, 56) +
      g(
        'in-flight',
        nested(suit(kit, playerColor(kit.seat)), 100, 3, 40, 50) +
          repeat(9, (i) => b(mid, 95 + ((i * 13) % 51), 10 + ((i * 31) % 39), 2, 2)),
      ) +
      g('in-seal', rail) +
      mirror(240, g('in-seal', rail)) +
      g(
        'in-pressure',
        repeat(7, (i) => b(ice, 69 + i * 6, 9 + i * 6, 19, 1)),
      ) +
      g('', scan, 56),
  )
}
export const stamp = (skip = false) =>
  svg(
    16,
    16,
    b(ink, 0, 0, 16, 16, 2) +
      b(skip ? gold : mint, 1, 1, 14, 14, 2) +
      p(ink, skip ? 'M3 4h2v2h2v2h2v2H7v2H5v2H3ZM10 4h3v9h-3Z' : 'M3 7h3v2h2V7h2V5h3v3h-2v2H9v2H5v-2H3Z'),
  )
