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
  rust,
  orange,
  gold,
} from '../roles/pixels'
import './station.css'

const mint = '#79ffe1',
  red = '#fa6974',
  blue = '#70c8ff',
  lilac = '#c69afa',
  amber = '#d9984e',
  crate = '#ac7851',
  crateDark = '#6e492f',
  aqua = '#54c4bd',
  whiteHot = '#fff8cf'

// Integer stepped octagon and outline ring (no curves, circles, or fractional strokes).
const oct = (c: string, cx: number, cy: number, r: number, k: number) =>
  b(c, cx - r, cy - r, r * 2, r * 2, k)

const ringFrame = (c: string, x: number, y: number, w: number, h: number, t: number) =>
  p(
    c,
    `M${x} ${y}h${w}v${h}H${x}ZM${x + t} ${y + t}v${h - t * 2}h${w - t * 2}v-${h - t * 2}Z`,
  )

const octRing = (c: string, cx: number, cy: number, r: number, k: number, t: number) => {
  const ir = r - t
  const ik = Math.max(1, k - Math.ceil(t * 0.6))
  return (
    b(c, cx - r + k, cy - r, (r - k) * 2, t) +
    b(c, cx - r + k, cy + ir, (r - k) * 2, t) +
    b(c, cx - r, cy - r + k, t, (r - k) * 2) +
    b(c, cx + ir, cy - r + k, t, (r - k) * 2) +
    b(c, cx - r + ik, cy - r + ik, k - ik + 2, t) +
    b(c, cx + ir - (k - ik) - 2, cy - r + ik, k - ik + 2, t) +
    b(c, cx - r + ik, cy + ir - ik, k - ik + 2, t) +
    b(c, cx + ir - (k - ik) - 2, cy + ir - ik, k - ik + 2, t)
  )
}

const rib = (x: number, y: number, h = 78) =>
  b(ink, x, y, 10, h) +
  b(mid, x + 2, y, 6, h) +
  b(pale, x + 2, y, 2, h - 10) +
  repeat(3, (i) => b(deep, x, y + 6 + 26 * i, 10, 7) + b(ice, x + 3, y + 8 + 26 * i, 4, 2))

const cross = (c: string, cx: number, cy: number, arm: number, w: number) =>
  b(c, cx - arm, cy - w, arm * 2, w * 2) + b(c, cx - w, cy - arm, w * 2, arm * 2)

const boltStrip = (x: number, y: number, w: number, n: number, c: string) =>
  repeat(n, (i) => b(c, x + Math.floor((i * (w - 4)) / Math.max(1, n - 1)), y, 4, 4))

// ---------- LAB ----------
function specimen(ring: boolean) {
  const vessel =
    b(ink, 6, 6, 188, 88, 10) +
    b(mid, 9, 9, 182, 80, 10) +
    b('#0d404e', 12, 13, 176, 70, 8) +
    b('#196474', 16, 18, 168, 58, 8) +
    b('#123a50', 18, 49, 164, 26, 6) +
    repeat(8, (i) =>
      b('#55bfbf', 24 + 20 * i, 64 - ((i * 11) % 34), 3, 3) +
      b(ice, 28 + 20 * i, 58 - ((i * 13) % 28), 2, 2),
    ) +
    group(
      'bio-bubble',
      repeat(5, (i) => b('#9ff5e7', 28 + 34 * i, 66 - ((i * 9) % 24), 3, 3)),
    ) +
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
      ? rib(38, 8) +
        rib(152, 8) +
        b(ink, 66, 79, 70, 13) +
        repeat(8, (i) => b(i < 6 ? mint : steel, 71 + 8 * i, 83, 5, 4)) +
        b(ink, 14, 2, 20, 8) +
        b(mint, 18, 4, 12, 4)
      : b(ink, 87, 1, 24, 20) +
        b(pale, 92, 3, 14, 20) +
        p(ink, 'M94 21h10v10h-4v-5h-4v5h-4V21Z') +
        rib(17, 9) +
        rib(174, 9) +
        b(ink, 62, 80, 76, 12) +
        repeat(6, (i) => b(i < 4 ? mint : gold, 68 + i * 11, 84, 7, 4)))
  )
}

function labBench(ring: boolean, index: number) {
  const flipped = index % 2 === 1
  const vials = [mint, '#ff89a6', blue, gold]
  const tubeRack =
    b(ink, 12, 16, 74, 68, 4) +
    b('#113544', 16, 20, 66, 60, 2) +
    b(steel, 18, 66, 62, 10) +
    b(pale, 18, 30, 62, 4) +
    repeat(4, (i) => {
      const vx = 23 + i * 15
      const fillTop = 36 + (i % 2) * 8
      return (
        b(pale, vx, 24, 10, 44) +
        b(ink, vx + 1, 22, 8, 4) +
        b(deep, vx + 2, 26, 6, 40) +
        b(vials[(i + index) % 4], vx + 2, fillTop, 6, 66 - fillTop) +
        b(ice, vx + 3, 28, 2, 24)
      )
    })
  const dishes =
    b(ink, 92, 16, 40, 68, 3) +
    b('#133344', 96, 20, 32, 60) +
    oct(pale, 112, 36, 12, 4) +
    oct('#195866', 112, 36, 9, 3) +
    b(mint, 107, 32, 6, 6, 1) +
    b('#ff9baa', 113, 37, 4, 4, 1) +
    oct(pale, 112, 64, 12, 4) +
    oct('#1d4b59', 112, 64, 9, 3) +
    b(gold, 108, 60, 5, 5, 1) +
    b(mint, 114, 65, 4, 4, 1)
  const scope =
    b(ink, 138, 16, 50, 68, 4) +
    b('#19384a', 142, 20, 42, 60, 2) +
    b(steel, 148, 66, 30, 10) +
    b(pale, 150, 68, 26, 4) +
    b(mid, 168, 30, 8, 36) +
    b(ice, 170, 32, 2, 30) +
    b(ink, 152, 22, 14, 24) +
    b(pale, 154, 24, 10, 18) +
    b(mint, 156, 42, 6, 5) +
    b(ink, 146, 50, 24, 6) +
    b(mint, 150, 48, 12, 3) +
    b(gold, 176, 46, 6, 8)
  const inner = tubeRack + dishes + scope
  const frameCol = ring ? '#3d6978' : '#4a7080'
  return (
    b(ink, 4, 5, 192, 90, 5) +
    b(frameCol, 8, 9, 184, 82, 4) +
    b(pale, 10, 11, 180, 3) +
    (flipped ? `<g transform="translate(200 0) scale(-1 1)">${inner}</g>` : inner) +
    b(ink, 12, 84, 176, 5) +
    group('lab-led', b(mint, 16, 85, 36, 3))
  )
}

function labCabinet(ring: boolean) {
  return (
    b(ink, 5, 5, 190, 90, 5) +
    b(ring ? '#345866' : '#3a6170', 9, 9, 182, 82, 4) +
    b(pale, 11, 11, 178, 3) +
    repeat(3, (i) => {
      const y = 17 + i * 23
      return (
        b(ink, 15, y, 110, 20) +
        b(deep, 18, y + 3, 104, 14) +
        b('#184f5c', 22, y + 5, 62, 10) +
        repeat(4, (j) => b(i === 1 && j === 2 ? '#ff89a6' : mint, 26 + j * 14, y + 7, 8, 6)) +
        b(pale, 90, y + 7, 26, 5) +
        b(ink, 94, y + 8, 18, 3)
      )
    }) +
    b(ink, 132, 17, 54, 66, 3) +
    b('#2a1d28', 136, 21, 46, 58) +
    b(gold, 144, 29, 30, 30, 8) +
    b(ink, 149, 34, 20, 20, 5) +
    b(gold, 155, 40, 8, 8, 2) +
    b(ink, 157, 42, 4, 4) +
    b(gold, 157, 29, 4, 9) +
    b(gold, 144, 47, 10, 4) +
    b(gold, 164, 47, 10, 4) +
    b(ink, 140, 64, 38, 10) +
    group('lab-led led-b', repeat(5, (i) => b(i < 4 ? mint : orange, 143 + i * 7, 67, 5, 4)))
  )
}

// ---------- REACTOR ----------
function reactorCore(ring: boolean) {
  const outer =
    b(ink, 52, 2, 96, 96, 12) +
    b(ring ? '#493137' : '#3d2a32', 56, 6, 88, 88, 10) +
    oct(ink, 100, 50, 41, 13) +
    oct(steel, 100, 50, 38, 12) +
    // Heavy radial magnetic clamp lugs (N/S/E/W + diagonal bolts).
    b(ink, 91, 2, 18, 16) +
    b(rust, 93, 4, 14, 12) +
    b(orange, 95, 6, 10, 4) +
    b(ink, 91, 82, 18, 16) +
    b(rust, 93, 84, 14, 12) +
    b(orange, 95, 90, 10, 4) +
    b(ink, 51, 41, 16, 18) +
    b(rust, 53, 43, 12, 14) +
    b(orange, 55, 45, 4, 10) +
    b(ink, 133, 41, 16, 18) +
    b(rust, 135, 43, 12, 14) +
    b(orange, 141, 45, 4, 10) +
    oct('#210e19', 100, 50, 31, 10) +
    octRing(rust, 100, 50, 30, 9, 3)

  const turbine = group(
    'core-spin',
    b(orange, 94, 23, 12, 6) +
      b(gold, 96, 24, 8, 4) +
      b(orange, 94, 71, 12, 6) +
      b(gold, 96, 72, 8, 4) +
      b(orange, 73, 44, 6, 12) +
      b(gold, 74, 46, 4, 8) +
      b(orange, 121, 44, 6, 12) +
      b(gold, 122, 46, 4, 8) +
      b(amber, 79, 29, 7, 7) +
      b(gold, 81, 31, 3, 3) +
      b(amber, 114, 29, 7, 7) +
      b(gold, 116, 31, 3, 3) +
      b(amber, 79, 64, 7, 7) +
      b(gold, 81, 66, 3, 3) +
      b(amber, 114, 64, 7, 7) +
      b(gold, 116, 66, 3, 3),
  )

  const plasma =
    oct('#7e1e24', 100, 50, 20, 6) +
    group(
      'core-pulse',
      oct(orange, 100, 50, 16, 5) +
        oct(gold, 100, 50, 11, 3) +
        oct(whiteHot, 100, 50, 6, 2) +
        cross(whiteHot, 100, 50, 10, 2),
    )

  const stabilizers = ring
    ? repeat(2, (i) => {
        const x = i ? 140 : 51
        return (
          b(ink, x, 14, 9, 72) +
          b('#4a2022', x + 2, 16, 5, 68) +
          group('pump-' + i, b(ink, x, 20, 9, 14) + b(pale, x + 2, 22, 5, 10) + b(gold, x, 31, 9, 3))
        )
      })
    : boltStrip(58, 10, 12, 2, gold) +
      boltStrip(130, 10, 12, 2, gold) +
      boltStrip(58, 86, 12, 2, gold) +
      boltStrip(130, 86, 12, 2, gold)

  return outer + turbine + plasma + stabilizers
}

function reactorConsole(ring: boolean) {
  return (
    b(ink, 4, 5, 192, 90, 5) +
    b(ring ? '#4c383b' : '#40313a', 8, 9, 184, 82, 4) +
    b(amber, 10, 11, 180, 3) +
    // Output gauge screen.
    b(ink, 14, 18, 110, 64, 3) +
    b('#210f17', 18, 22, 102, 56) +
    repeat(8, (i) => {
      const h = [18, 26, 36, 42, 46, 38, 30, 24][i]
      const col = i === 4 ? red : i > 2 && i < 6 ? orange : gold
      return b(steel, 24 + i * 12, 28, 8, 44) + b(col, 24 + i * 12, 72 - h, 8, h)
    }) +
    group('gauge-tick', b(whiteHot, 22, 34, 94, 2)) +
    // Right breaker switches + thermal dials.
    b(ink, 130, 18, 56, 64, 3) +
    b(deep, 134, 22, 48, 56) +
    repeat(2, (i) => {
      const y = 26 + i * 26
      return (
        b(ink, 138, y, 22, 22) +
        b(rust, 140, y + 2, 18, 18) +
        b(i ? gold : orange, 145, y + 5, 8, 12) +
        b(ink, 165, y + 2, 12, 18) +
        b(i ? red : gold, 167, y + (i ? 4 : 11), 8, 7)
      )
    })
  )
}

function reactorBattery(ring: boolean) {
  return (
    b(ink, 5, 5, 190, 90, 5) +
    b('#3b2f35', 9, 9, 182, 82, 4) +
    b(ring ? amber : rust, 14, 14, 172, 6) +
    b(ring ? amber : rust, 14, 80, 172, 6) +
    repeat(5, (i) => {
      const x = 15 + i * 35
      const lvl = i === 4 ? 3 : 4 + (i % 2)
      return (
        b(ink, x, 16, 30, 68, 3) +
        b(steel, x + 2, 18, 26, 64, 2) +
        b('#1b121b', x + 5, 24, 20, 50) +
        b(gold, x + 10, 12, 10, 6) +
        repeat(5, (j) =>
          b(j < lvl ? (j === 4 ? whiteHot : j > 1 ? orange : rust) : '#382529', x + 7, 66 - j * 9, 16, 6),
        ) +
        group('cell-led led-' + (i % 3), b(whiteHot, x + 7, 66 - (lvl - 1) * 9, 16, 3))
      )
    })
  )
}

// ---------- SECURITY ----------
function cctvFeed(x: number, y: number, w: number, h: number, mode: number) {
  const alert = mode === 2
  const scr = alert ? '#2a1c22' : '#081b2e'
  const lineCol = alert ? '#f59556' : '#58a8e6'
  let scene = ''
  if (mode === 0) {
    // Stepped corridor vanishing perspective.
    scene =
      ringFrame(lineCol, x + 11, y + 11, 18, 16, 2) +
      p(
        lineCol,
        `M${x + 2} ${y + 4}h4v3h4v4h3v4h-3v-3h-4V${y + 4}H${x + 2}ZM${x + 38} ${y + 4}h-4v3h-4v4h-3v4h3v-3h4V${y + 4}h4ZM${x + 2} ${y + 34}h4v-3h4v-4h3v-2h-3v2h-4v4H${x + 2}ZM${x + 38} ${y + 34}h-4v-3h-4v-4h-3v-2h3v2h4v4h4Z`,
      ) +
      b(ice, x + 18, y + 18, 4, 4)
  } else if (mode === 1) {
    // Sector overhead map feed with crew blip.
    scene =
      ringFrame(lineCol, x + 5, y + 5, w - 10, h - 10, 2) +
      b(lineCol, x + 16, y + 7, 2, h - 14) +
      b(lineCol, x + 7, y + 18, w - 14, 2) +
      b(mint, x + 22, y + 11, 5, 5) +
      b(blue, x + 9, y + 23, 5, 5)
  } else if (mode === 2) {
    // Locked bulkhead corridor feed with alert marker.
    scene =
      b('#522424', x + 12, y + 6, 16, 26) +
      b(lineCol, x + 12, y + 6, 16, 3) +
      b(lineCol, x + 12, y + 29, 16, 3) +
      b(red, x + 18, y + 14, 4, 10) +
      b(gold, x + 4, y + 12, 5, 14) +
      b(gold, x + 31, y + 12, 5, 14)
  } else {
    // Surveillance radar grid feed.
    scene =
      b('#15344f', x + 4, y + 18, w - 8, 2) +
      b('#15344f', x + 19, y + 4, 2, h - 8) +
      octRing(lineCol, x + 20, y + 19, 12, 4, 2) +
      p(mint, `M${x + 20} ${y + 19}h4v-4h4v-4h4v3h-4v4h-4v4h-4Z`) +
      b(whiteHot, x + 10, y + 12, 3, 3)
  }
  return (
    b(ink, x - 3, y - 3, w + 6, h + 14, 2) +
    b(steel, x - 2, y - 2, w + 4, h + 4) +
    b(scr, x, y, w, h) +
    scene +
    group('cctv-scan scan-' + mode, b(ice, x + 2, y + 4, w - 4, 2)) +
    group('rec-blink led-' + (mode % 3), b(alert ? red : mint, x + w - 7, y + 3, 4, 3)) +
    b(deep, x, y + h + 3, w, 6) +
    b(alert ? orange : blue, x + 2, y + h + 5, 12, 2) +
    b(pale, x + w - 10, y + h + 5, 8, 2)
  )
}

function securityWall(ring: boolean) {
  return (
    b(ink, 2, 4, 196, 92, 5) +
    b(ring ? '#253957' : '#2a4163', 6, 8, 188, 84, 4) +
    b(blue, 10, 11, 180, 3) +
    b(ink, 10, 17, 180, 6) +
    repeat(10, (i) => b(i === 5 ? red : i % 2 ? blue : steel, 14 + i * 17, 19, 11, 2)) +
    cctvFeed(12, 31, 40, 38, 0) +
    cctvFeed(57, 31, 40, 38, 1) +
    cctvFeed(102, 31, 40, 38, 2) +
    cctvFeed(147, 31, 40, 38, 3)
  )
}

function securityRack(ring: boolean) {
  return (
    b(ink, 5, 5, 190, 90, 5) +
    b(ring ? '#23344f' : '#273a59', 9, 9, 182, 82, 4) +
    // Twin magnetic tape archive towers with drive slats.
    repeat(2, (col) => {
      const x = 16 + col * 86
      return (
        b(ink, x, 14, 80, 72, 3) +
        b(steel, x + 3, 17, 74, 66) +
        // Dual stepped tape spools.
        b(deep, x + 7, 21, 66, 26) +
        `<g class="tape-reel" style="transform-origin:${x + 23}px 34px">${oct(pale, x + 23, 34, 9, 3) + oct(ink, x + 23, 34, 4, 1) + b(ink, x + 22, 26, 2, 4) + b(ink, x + 22, 38, 2, 4)}</g>` +
        `<g class="tape-reel reel-b" style="transform-origin:${x + 57}px 34px">${oct(pale, x + 57, 34, 9, 3) + oct(ink, x + 57, 34, 4, 1) + b(ink, x + 56, 26, 2, 4) + b(ink, x + 56, 38, 2, 4)}</g>` +
        b(orange, x + 32, 33, 16, 2) +
        // Archive blade slots + status LEDs.
        repeat(3, (r) => {
          const y = 51 + r * 10
          return (
            b(ink, x + 7, y, 66, 8) +
            b(mid, x + 10, y + 2, 38, 4) +
            b(r === col ? amber : blue, x + 52, y + 2, 8, 4) +
            group('tx-led led-' + ((col + r) % 3), b(r === 1 ? red : mint, x + 64, y + 2, 5, 4))
          )
        })
      )
    })
  )
}

function securityConsole(ring: boolean) {
  return (
    b(ink, 4, 5, 192, 90, 5) +
    b(ring ? '#233856' : '#284061', 8, 9, 184, 82, 4) +
    b(blue, 10, 11, 180, 3) +
    // Sector dispatch map screen.
    b(ink, 14, 18, 106, 64, 3) +
    b('#0b2038', 18, 22, 98, 56) +
    ringFrame(blue, 24, 28, 30, 18, 2) +
    ringFrame(blue, 74, 28, 30, 18, 2) +
    ringFrame(blue, 48, 54, 36, 18, 2) +
    b(steel, 54, 36, 20, 4) +
    b(steel, 42, 46, 6, 12) +
    b(steel, 84, 46, 6, 12) +
    group('map-blip', b(mint, 36, 34, 6, 6) + b(red, 86, 34, 6, 6)) +
    group('map-blip led-b', b(gold, 62, 60, 6, 6)) +
    // Alert button cluster + intercom grille.
    b(ink, 128, 18, 58, 64, 3) +
    b(deep, 132, 22, 50, 56) +
    repeat(6, (i) =>
      b(i === 2 ? red : i === 5 ? gold : blue, 137 + (i % 3) * 14, 27 + Math.floor(i / 3) * 14, 10, 10),
    ) +
    repeat(4, (i) => b(mid, 137, 58 + i * 4, 40, 2))
  )
}

// ---------- STORAGE ----------
function shelfRack() {
  return (
    b(ink, 5, 4, 190, 92, 4) +
    b('#211d22', 11, 9, 178, 82) +
    // Rear cross-bracing silhouette for open-rack depth.
    b(steel, 24, 14, 4, 72) +
    b(steel, 172, 14, 4, 72) +
    // Vertical steel uprights.
    repeat(3, (i) => b('#53697d', 8 + i * 88, 6, 8, 88) + b(pale, 10 + i * 88, 8, 2, 84)) +
    // Two orange industrial rack beams.
    b(ink, 8, 46, 184, 8) +
    b(orange, 10, 48, 180, 4) +
    b(ink, 8, 84, 184, 8) +
    b(orange, 10, 86, 180, 4) +
    // Upper shelf cargo boxes (asymmetric sizes).
    b(ink, 20, 18, 36, 28) +
    b(crate, 22, 20, 32, 24) +
    b(gold, 22, 20, 32, 4) +
    b(pale, 34, 28, 12, 8) +
    b(ink, 58, 26, 34, 20) +
    b('#5e7c8a', 60, 28, 30, 16) +
    b(red, 64, 32, 8, 8) +
    b(ink, 110, 14, 40, 32) +
    b('#9b8254', 112, 16, 36, 28) +
    b(ink, 124, 16, 6, 28) +
    b(pale, 114, 24, 8, 6) +
    b(ink, 152, 24, 30, 22) +
    b(crate, 154, 26, 26, 18) +
    b(gold, 154, 26, 26, 3) +
    // Lower shelf crates + blue tote bin.
    b(ink, 20, 56, 46, 28) +
    b('#8c623d', 22, 58, 42, 24) +
    b(ink, 36, 58, 6, 24) +
    b(gold, 24, 62, 10, 4) +
    b(ink, 69, 62, 24, 22) +
    b('#3b6e8a', 71, 64, 20, 18) +
    b(ice, 73, 66, 16, 3) +
    b(ink, 108, 56, 38, 28) +
    b('#5a7568', 110, 58, 34, 24) +
    b(amber, 114, 64, 26, 4) +
    b(ink, 150, 58, 32, 26) +
    b(crate, 152, 60, 28, 22) +
    b(ink, 160, 64, 12, 10) +
    b(pale, 162, 66, 8, 6)
  )
}

function tallRack() {
  return (
    b(ink, 5, 4, 190, 92, 4) +
    b('#1d1b22', 10, 8, 180, 84) +
    // Three-bay shelving grid with diagonal side X-trusses.
    repeat(4, (i) => b('#5f7285', 8 + i * 58, 6, 8, 88) + b(ice, 10 + i * 58, 8, 2, 80)) +
    b(amber, 10, 34, 180, 4) +
    b(amber, 10, 62, 180, 4) +
    b(amber, 10, 88, 180, 4) +
    // Top row: flat supply cartons.
    b(crate, 18, 13, 46, 21) +
    b(ink, 36, 13, 6, 21) +
    b('#6b7f92', 78, 18, 42, 16) +
    b(gold, 82, 22, 16, 4) +
    b('#9c6e46', 135, 11, 44, 23) +
    b(pale, 141, 17, 14, 8) +
    // Middle row: tool totes & hazmat box.
    b('#427488', 20, 40, 20, 22) +
    b('#427488', 43, 40, 20, 22) +
    b(ice, 24, 43, 12, 3) +
    b(ice, 47, 43, 12, 3) +
    b(crateDark, 78, 39, 44, 23) +
    b(gold, 82, 43, 36, 4) +
    b(red, 140, 42, 24, 20) +
    b(gold, 146, 48, 12, 8) +
    // Bottom row: heavy bolted pallet cases.
    b('#7a6544', 18, 67, 46, 21) +
    b(ink, 24, 71, 34, 6) +
    b('#4d6878', 76, 66, 46, 22) +
    b(orange, 82, 70, 14, 5) +
    b(crate, 134, 66, 46, 22) +
    b(ink, 142, 66, 6, 22) +
    b(ink, 162, 66, 6, 22)
  )
}

function freightBox() {
  return (
    b(ink, 5, 5, 190, 90, 4) +
    b('#8a593a', 9, 9, 182, 82, 3) +
    // Corrugated steel ribs.
    repeat(10, (i) => b(i % 2 ? '#73472d' : '#a86e48', 13 + i * 17, 13, 14, 64)) +
    // Corner armored steel bumpers.
    b(steel, 9, 9, 16, 16) +
    b(steel, 175, 9, 16, 16) +
    b(steel, 9, 75, 16, 16) +
    b(steel, 175, 75, 16, 16) +
    // Dual ratchet tie-down straps with gold buckles.
    b(ink, 42, 5, 16, 90) +
    b(gold, 45, 38, 10, 16) +
    b(ink, 47, 42, 6, 8) +
    b(ink, 142, 5, 16, 90) +
    b(gold, 145, 38, 10, 16) +
    b(ink, 147, 42, 6, 8) +
    // Manifest stencil block (non-text barcode bars).
    b(ink, 74, 28, 52, 30) +
    b(pale, 78, 32, 44, 22) +
    repeat(7, (i) => b(ink, 82 + i * 5, 36, i % 3 ? 2 : 3, 14)) +
    // Bottom hazard bumper strip.
    b(ink, 9, 73, 182, 14) +
    repeat(12, (i) => b(i % 2 ? gold : ink, 14 + i * 14, 76, 11, 8))
  )
}

function drumPallet() {
  const colors = ['#40738f', rust, '#687d52', rust, '#40738f', '#8f7240']
  const rims = [blue, orange, '#a3bf7b', orange, blue, gold]
  return (
    b(ink, 5, 5, 190, 90, 4) +
    // Slatted pallet frame.
    b('#5e422c', 10, 10, 180, 80) +
    repeat(5, (i) => b('#38261a', 12, 16 + i * 16, 176, 4)) +
    // 2x3 stepped octagonal industrial barrels seen from above.
    repeat(6, (i) => {
      const col = i % 3
      const row = Math.floor(i / 3)
      const cx = 42 + col * 58
      const cy = 29 + row * 40
      return (
        oct(ink, cx, cy, 18, 6) +
        oct(colors[i], cx, cy, 15, 5) +
        octRing(rims[i], cx, cy, 13, 4, 2) +
        b(ink, cx - 6, cy - 5, 4, 4) +
        b(pale, cx + 4, cy + 2, 4, 4)
      )
    }) +
    // Cross-pallet securing bars.
    b(ink, 10, 47, 180, 5) +
    b(gold, 14, 48, 172, 2)
  )
}

function cryoSkid() {
  return (
    b(ink, 5, 4, 190, 92, 5) +
    b(steel, 10, 11, 180, 74) +
    // Top pipe manifold linking all 4 cylinders.
    b(ink, 18, 11, 164, 9) +
    b(pale, 22, 13, 156, 4) +
    repeat(4, (i) => {
      const x = 16 + i * 43
      return (
        b(ink, x - 1, 18, 40, 62, 7) +
        b(mid, x + 1, 20, 36, 58, 6) +
        b(blue, x + 4, 34, 30, 16) +
        b(ice, x + 7, 24, 4, 48) +
        b(gold, x + 15, 16, 8, 5)
      )
    }) +
    b(deep, 7, 56, 186, 14) +
    repeat(15, (i) => b(i % 2 ? gold : ink, 10 + i * 12, 59, 10, 7))
  )
}

function cargoBay(ring: boolean, index: number) {
  const order = ring
    ? [shelfRack, freightBox, drumPallet, tallRack, cryoSkid]
    : [cryoSkid, shelfRack, freightBox, drumPallet, tallRack]
  const slot = Math.abs(index) % order.length
  return (
    order[slot]() +
    b(ink, 178, 8, 12, 8) +
    group('bay-led led-' + (slot % 3), b(slot % 2 ? gold : orange, 180, 10, 8, 4))
  )
}

// ---------- MEDBAY ----------
function medBed(ring: boolean, index: number) {
  const ecgShift = (index % 2) * 3
  return (
    b(ink, 5, 5, 190, 90, 8) +
    b(ring ? steel : '#4b6878', 9, 9, 182, 82, 7) +
    // Side guard rails.
    b(pale, 28, 11, 108, 4) +
    b(pale, 28, 85, 108, 4) +
    // Mattress + pillow.
    b('#154d59', 15, 17, 136, 66, 6) +
    b(ice, 21, 23, 30, 54, 4) +
    b('#cce6ec', 25, 27, 22, 46, 3) +
    // Folded sterile blanket with crisp medical cross.
    b(aqua, 58, 19, 88, 62, 5) +
    b('#8ceae2', 58, 19, 10, 62) +
    b(ink, 82, 26, 46, 46, 4) +
    b('#1a5e63', 85, 29, 40, 40, 3) +
    cross(ice, 105, 49, 15, 5) +
    // Bedside ECG vital-signs monitor.
    b(ink, 155, 19, 32, 62, 3) +
    b('#081e2c', 159, 23, 24, 54) +
    p(
      mint,
      `M161 ${50 + ecgShift}h4v-6h3v-10h3v24h3v-14h3v6h4v3h-5v-3h-2v13h-3V43h-2v10h-8Z`,
    ) +
    group('ecg-pulse led-' + (index % 3), b(red, 162, 26, 5, 5) + b(ice, 163, 27, 3, 3)) +
    b(gold, 170, 26, 10, 3)
  )
}

function medicalStation(ring: boolean) {
  return (
    b(ink, 5, 4, 190, 92, 6) +
    b(ring ? '#49737a' : '#537e85', 9, 8, 182, 84, 5) +
    b(ice, 13, 11, 174, 3) +
    // Left IV / med-pack cartridge slots.
    b(ink, 14, 18, 46, 64, 3) +
    b('#123a44', 18, 22, 38, 56) +
    repeat(3, (i) => b(pale, 22 + i * 11, 28, 8, 24, 2) + b(i === 1 ? red : aqua, 24 + i * 11, 36, 4, 14)) +
    b(mint, 22, 58, 30, 8) +
    // Bold central medical cross emblem.
    b(ink, 67, 16, 66, 68, 6) +
    b(ice, 71, 20, 58, 60, 5) +
    cross('#19827b', 100, 50, 22, 8) +
    // Right vital scanner readout.
    b(ink, 140, 18, 46, 64, 3) +
    b('#0a2433', 144, 22, 38, 56) +
    p(mint, 'M146 42h7v-8h4v18h4v-12h5v4h14v3h-16v-3h-2v12h-4V38h-3v7h-9Z') +
    group('med-scan', b(ice, 146, 26, 34, 2)) +
    group('lab-led', repeat(3, (i) => b(i === 0 ? mint : gold, 148 + i * 11, 60, 8, 6)))
  )
}

// ---------- COMMUNICATIONS ----------
function commsAntenna(ring: boolean) {
  const dishBg = ring ? '#11444b' : '#231c4a'
  const ringCol = ring ? '#47948e' : '#856ec9'
  const armCol = ring ? mint : lilac
  return (
    b(ink, 52, 2, 96, 96, 14) +
    b(ring ? '#2a4654' : '#352f59', 56, 6, 88, 88, 12) +
    oct(dishBg, 100, 50, 40, 13) +
    // Stepped concentric parabolic dish rings (no ellipses).
    octRing(ringCol, 100, 50, 36, 12, 2) +
    octRing(ringCol, 100, 50, 26, 9, 2) +
    octRing(ringCol, 100, 50, 15, 5, 2) +
    // Dish truss cross-braces.
    b(steel, 98, 13, 4, 74) +
    b(steel, 63, 48, 74, 4) +
    // Rotating radar sweep arm with stepped trailing echo.
    group(
      'radar-arm',
      p(ring ? '#2b8a82' : '#5e4694', 'M100 44h10v-6h8v-6h8v-6h6v10h-6v6h-8v6h-10Z') +
        p(armCol, 'M99 48h8v-6h7v-6h7v-6h7v-6h6v5h-5v6h-7v6h-7v6h-7v6h-9Z'),
    ) +
    // Center transmitter feedhorn hub + beacon.
    oct(ink, 100, 50, 8, 3) +
    oct(ice, 100, 50, 5, 2) +
    boltStrip(58, 8, 14, 2, armCol) +
    boltStrip(128, 8, 14, 2, armCol) +
    boltStrip(58, 88, 14, 2, armCol) +
    boltStrip(128, 88, 14, 2, armCol)
  )
}

function commsConsole(ring: boolean) {
  const accent = ring ? mint : lilac
  return (
    b(ink, 4, 5, 192, 90, 5) +
    b('#312d50', 8, 9, 184, 82, 4) +
    b(accent, 10, 11, 180, 3) +
    // Wide radio waveform oscilloscope display.
    b(ink, 14, 18, 114, 64, 3) +
    b('#0e162e', 18, 22, 106, 56) +
    b('#292d59', 18, 49, 106, 2) +
    repeat(16, (i) => {
      const h = [6, 14, 22, 10, 20, 24, 12, 18, 24, 14, 8, 16, 22, 12, 16, 8][i]
      return group(
        i % 2 ? 'wave-pulse' : 'wave-pulse-b',
        b(i % 4 === 0 ? mint : accent, 22 + i * 6, 50 - h, 4, h * 2),
      )
    }) +
    // Right TX/RX signal ladders and channel keys.
    b(ink, 134, 18, 52, 64, 3) +
    b(deep, 138, 22, 44, 56) +
    repeat(2, (c) =>
      repeat(5, (r) =>
        b(r < 4 - c ? (c ? mint : accent) : '#2a2a47', 142 + c * 11, 56 - r * 7, 8, 5),
      ),
    ) +
    repeat(6, (i) => b(i === 1 ? orange : pale, 166 + (i % 2) * 8, 28 + Math.floor(i / 2) * 14, 6, 10))
  )
}

function commsRack(ring: boolean) {
  const accent = ring ? mint : lilac
  return (
    b(ink, 5, 5, 190, 90, 5) +
    b('#2f2c4e', 9, 9, 182, 82, 4) +
    repeat(4, (i) => {
      const y = 14 + i * 18
      return (
        b(ink, 15, y, 170, 15) +
        b(deep, 18, y + 3, 164, 9) +
        repeat(6, (j) => b(j % 2 ? steel : pale, 22 + j * 14, y + 5, 10, 5)) +
        group(
          'tx-led led-' + (i % 3),
          repeat(5, (j) =>
            b(j < 4 - (i % 2) ? (j === 3 ? mint : accent) : '#292944', 112 + j * 12, y + 5, 8, 5),
          ),
        )
      )
    })
  )
}

function commsBattery(ring: boolean) {
  const accent = ring ? mint : lilac
  return (
    b(ink, 5, 5, 190, 90, 5) +
    b('#2d2c4a', 9, 9, 182, 82, 4) +
    b(accent, 14, 14, 172, 4) +
    repeat(4, (i) => {
      const x = 16 + i * 42
      return (
        b(ink, x, 22, 36, 58, 3) +
        b(steel, x + 3, 25, 30, 52) +
        repeat(4, (j) => b(j < 3 || i !== 2 ? accent : '#303152', x + 7, 62 - j * 10, 22, 6)) +
        group(
          'cell-led led-' + (i % 3),
          b(i !== 2 ? mint : accent, x + 7, 32, 22, 6),
        ) +
        b(gold, x + 13, 17, 10, 6)
      )
    })
  )
}

// Only cabinet-local artwork. Collision footprints and ports belong to RoomPaths.
function insert(kind: string, ring: boolean, index: number, room = ''): string {
  switch (kind) {
    case 'specimen':
      return specimen(ring)
    case 'bench':
      return labBench(ring, index)
    case 'cabinet':
      return labCabinet(ring)
    case 'core':
      return reactorCore(ring)
    case 'security':
      return securityWall(ring)
    case 'cargo':
      return cargoBay(ring, index)
    case 'bed':
      return medBed(ring, index)
    case 'medical':
      return medicalStation(ring)
    case 'antenna':
      return commsAntenna(ring)
    case 'console':
      return room === 'Reactor'
        ? reactorConsole(ring)
        : room === 'Communications'
          ? commsConsole(ring)
          : securityConsole(ring)
    case 'battery':
      return room === 'Communications' ? commsBattery(ring) : reactorBattery(ring)
    case 'rack':
      return room === 'Communications' ? commsRack(ring) : securityRack(ring)
    default:
      return ''
  }
}
function securityWing(w: number, h: number, side: number): string {
  const count = w >= 140 ? 2 : 1
  const pad = 6
  const stripW = w >= 140 ? 26 : 22
  const availW = w - pad * (count + 2) - stripW
  const mw = Math.floor(availW / count)
  const mh = h - 22
  const ledX = side ? pad : w - pad - stripW
  const startX = side ? pad + stripW + pad : pad
  const leds =
    b(ink, ledX, 6, stripW, h - 12, 2) +
    b(deep, ledX + 2, 8, stripW - 4, h - 16) +
    repeat(Math.max(3, Math.floor((h - 24) / 9)), (i) =>
      b(i === 1 ? red : i % 2 ? blue : mint, ledX + 5, 11 + i * 9, stripW - 10, 5),
    )
  const screens = repeat(count, (i) => {
    const mx = startX + i * (mw + pad)
    const feed = (side * 2 + i) % 4
    const innerW = mw - 8
    const innerH = mh - 8
    const scrBg = feed === 2 ? '#291c22' : '#081b2e'
    const ln = feed === 2 ? '#f59556' : '#58a8e6'
    let art = ''
    if (feed === 0) {
      art =
        ringFrame(ln, mx + 12, 16, innerW - 16, innerH - 12, 2) +
        b(ln, mx + 6, 12, 6, 2) +
        b(ln, mx + mw - 12, 12, 6, 2) +
        b(ln, mx + 6, 12 + innerH - 6, 6, 2) +
        b(ln, mx + mw - 12, 12 + innerH - 6, 6, 2) +
        b(ice, mx + Math.floor(mw / 2) - 2, 10 + Math.floor(innerH / 2) - 2, 4, 4)
    } else if (feed === 1) {
      art =
        ringFrame(ln, mx + 8, 14, innerW - 8, innerH - 8, 2) +
        b(ln, mx + Math.floor(mw / 2) - 1, 16, 2, innerH - 12) +
        b(ln, mx + 10, 10 + Math.floor(innerH / 2), innerW - 12, 2) +
        b(mint, mx + 14, 18, 5, 5) +
        b(blue, mx + mw - 20, 10 + innerH - 10, 5, 5)
    } else if (feed === 2) {
      art =
        b('#522424', mx + Math.floor(mw / 2) - 8, 14, 16, innerH - 8) +
        b(ln, mx + Math.floor(mw / 2) - 8, 14, 16, 3) +
        b(ln, mx + Math.floor(mw / 2) - 8, 10 + innerH - 3, 16, 3) +
        b(red, mx + Math.floor(mw / 2) - 2, 14 + Math.floor((innerH - 16) / 2), 4, 8)
    } else {
      const rcx = mx + Math.floor(mw / 2)
      const rcy = 10 + Math.floor(innerH / 2)
      const rr = Math.min(12, Math.floor((Math.min(innerW, innerH) - 6) / 2))
      art =
        b('#15344f', mx + 6, rcy - 1, innerW - 4, 2) +
        b('#15344f', rcx - 1, 12, 2, innerH - 4) +
        octRing(ln, rcx, rcy, rr, Math.max(2, Math.floor(rr / 3)), 2) +
        b(mint, rcx, rcy - 4, 5, 3) +
        b(whiteHot, rcx - 6, rcy + 2, 3, 3)
    }
    return (
      b(ink, mx, 6, mw, h - 12, 2) +
      b(steel, mx + 2, 8, mw - 4, mh) +
      b(scrBg, mx + 4, 10, innerW, innerH) +
      art +
      group('cctv-scan scan-' + feed, b(ice, mx + 6, 14, innerW - 4, 2)) +
      group('rec-blink led-' + (feed % 3), b(feed === 2 ? red : mint, mx + mw - 10, 12, 4, 3)) +
      b(deep, mx + 4, 10 + mh, innerW, 5) +
      b(feed === 2 ? orange : blue, mx + 6, 11 + mh, Math.max(8, Math.floor(innerW / 3)), 3)
    )
  })
  return b(ink, 0, 0, w, h, 3) + b('#22344f', 2, 2, w - 4, h - 4, 2) + leds + screens
}

function wing(kind: string, w: number, h: number, side: number): string {
  return kind === 'security' ? securityWing(w, h, side) : ''
}

Object.assign(window, { StationInserts: insert, StationWing: wing })

function crewSprite(color: string, look: string, seat = -1) {
  return suit({ look, seat }, color).replace('<svg ', '<svg class="flight-suit" ')
}
Object.assign(window, { crewSprite })
document.dispatchEvent(new Event('crew-sprite-ready'))
Object.assign(window, { stationNetwork: network })
