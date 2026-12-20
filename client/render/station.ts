import { network } from './network'
import { suit } from '../incident/suit'
import {
  box as b,
  path as p,
  repeat,
  group,
  ink,
  deep,
  mid,
  steel,
  pale,
  ice,
  orange,
  gold,
} from '../roles/pixels'
import './station.css'

const mint = '#79ffe1',
  red = '#fa6974',
  blue = '#70c8ff'
const rib = (x: number, y: number) =>
  b(ink, x, y, 10, 78) +
  b(mid, x + 2, y, 6, 78) +
  b(pale, x + 2, y, 2, 68) +
  repeat(3, (i) => b(deep, x, y + 6 + 26 * i, 10, 7) + b(ice, x + 3, y + 8 + 26 * i, 4, 2))
function culture(ring: boolean) {
  const vessel =
    b(ink, 6, 6, 188, 88, 10) +
    b(mid, 9, 9, 182, 80, 10) +
    b('#0d404e', 12, 13, 176, 70, 8) +
    b('#196474', 16, 18, 168, 58, 8) +
    b('#123a50', 18, 49, 164, 26, 6) +
    repeat(8, (i) => b('#55bfbf', 24 + 20 * i, 64 - ((i * 11) % 34), 3, 3)) +
    group(
      'culture-float',
      p(
        '#71204a',
        'M35 39h20v7h16v-6h13v-9h25v7h14v11h16v-8h8v-9h15v5h-10v10h-8v8h-24v7h-13v6H83v-8H68v-8H50v-7H35Z',
      ) +
        p(red, 'M72 46h13v-9h22v6h10v12h-14v6H87v-7H72Z') +
        b(gold, 89, 41, 17, 14, 3) +
        b(ink, 95, 42, 5, 12) +
        p('#ff9baa', 'M83 47H67v-9H54v-5h17v9h12ZM111 52h15v10h19v4h-23V56h-11Z'),
    ) +
    b('#9ff5e7', 24, 20, 78, 3) +
    b(ice, 24, 24, 25, 2) +
    b('#98e9dd', 138, 68, 31, 2)
  return (
    vessel +
    (ring
      ? rib(40, 8) +
        rib(152, 8) +
        b(ink, 66, 79, 70, 13) +
        repeat(8, (i) => b(i < 6 ? mint : steel, 71 + 8 * i, 83, 5, 4))
      : b(ink, 87, 1, 24, 20) +
        b(pale, 92, 3, 14, 20) +
        p(ink, 'M94 21h10v10h-4v-5h-4v5h-4V21Z') +
        rib(17, 9) +
        rib(174, 9))
  )
}

// Only cabinet-local artwork. Collision footprints and ports belong to RoomPaths.
function insert(kind: string, ring: boolean, index: number): string {
  if (kind === 'specimen') return culture(ring)
  if (kind === 'core' && ring)
    return (
      b(ink, 53, 4, 94, 92, 6) +
      repeat(3, (i) => {
        const x = 58 + i * 29
        return (
          b(steel, x, 9, 24, 81, 3) +
          b('#822f28', x + 3, 13, 18, 70) +
          repeat(6, (j) => b(j % 2 ? orange : gold, x + 5, 19 + 10 * j, 14, 4)) +
          group(
            'pump-' + i,
            b(ink, x + 1, 19, 22, 22) +
              b(mid, x + 3, 21, 18, 15) +
              b(pale, x + 4, 21, 4, 14) +
              b(gold, x, 36, 24, 3),
          )
        )
      })
    )
  if (kind === 'bed' && ring)
    return (
      b(ink, 6, 5, 188, 90, 9) +
      b(steel, 10, 10, 180, 76, 8) +
      b('#124956', 18, 17, 164, 60, 8) +
      b('#337a88', 27, 23, 145, 47, 7) +
      b(pale, 34, 28, 30, 36, 6) +
      repeat(5, (i) => b('#69c4bc', 76 + i * 17, 31, 12, 30, 3)) +
      rib(18, 9) +
      rib(163, 9) +
      b(ice, 48, 20, 90, 3) +
      b(ink, 82, 72, 37, 19) +
      p(mint, 'M98 74h5v5h6v5h-6v5h-5v-5h-6v-5h6Z')
    )
  if (kind === 'security' && ring)
    return (
      b(ink, 3, 5, 194, 88, 5) +
      b('#102d42', 9, 10, 182, 74) +
      p(blue, 'M40 23h120v48H40ZM44 27v40h112V27Z') +
      p(
        mid,
        'M42 67h12v-6h16v-6h16v-6h16v-6h16v-6h16v-6h15v-6h9v5h-8v6h-15v6h-16v6h-16v6H87v6H71v6H55v6H42Z',
      ) +
      repeat(
        6,
        (i) =>
          b(mint, 35 + (i % 3) * 58, i < 3 ? 18 : 63, 14, 12, 2) +
          b(ink, 39 + (i % 3) * 58, i < 3 ? 21 : 66, 6, 6),
      )
    )
  if (kind === 'cargo' && ring)
    return (
      b(ink, 6, 5, 188, 90, 5) +
      repeat(3, (i) => {
        const x = 12 + 60 * i
        return (
          b('#755135', x, 12, 55, 75, 4) +
          b('#ac7851', x + 4, 15, 47, 60, 4) +
          b(gold, x + 6, 17, 42, 3) +
          b(ink, x + 10, 34, 34, 20) +
          repeat(4, (j) => b(pale, x + 14 + j * 7, 38, 2 + (j % 2), 11))
        )
      }) +
      rib(33, 8) +
      rib(156, 8) +
      b(deep, 8, 61, 184, 9) +
      b(orange, 9, 63, 182, 3)
    )
  if (kind === 'antenna' && ring)
    return (
      b(ink, 53, 3, 94, 94, 16) +
      b('#11444b', 58, 8, 84, 84, 16) +
      repeat(3, (i) =>
        p(
          '#47948e',
          `M${65 + i * 10} ${15 + i * 10}h${70 - i * 20}v${70 - i * 20}h-${70 - i * 20}ZM${67 + i * 10} ${17 + i * 10}v${66 - i * 20}h${66 - i * 20}v-${66 - i * 20}Z`,
        ),
      ) +
      group('radar-arm', p(mint, 'M99 48h8v-6h7v-6h7v-6h7v-6h6v5h-5v6h-7v6h-7v6h-7v6h-9Z')) +
      b(ice, 96, 46, 8, 8)
    )
  if (kind === 'cargo' && index === 0)
    return (
      b(ink, 5, 4, 190, 92, 5) +
      b(steel, 10, 11, 180, 74) +
      repeat(
        4,
        (i) =>
          b(mid, 16 + i * 43, 18, 38, 62, 7) +
          b(blue, 19 + i * 43, 32, 32, 16) +
          b(ice, 23 + i * 43, 23, 4, 48),
      ) +
      b(deep, 7, 55, 186, 14) +
      repeat(15, (i) => b(i % 2 ? gold : ink, 10 + i * 12, 58, 10, 7))
    )
  return ''
}
Object.assign(window, { StationInserts: insert })

function crewSprite(color: string, look: string) {
  return suit({ look, seat: 0 }, color).replace('<svg ', '<svg class="flight-suit" ')
}
Object.assign(window, { crewSprite })
document.dispatchEvent(new Event('crew-sprite-ready'))
Object.assign(window, { stationNetwork: network })
