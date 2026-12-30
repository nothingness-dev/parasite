import { element } from './game'

// Full-screen integer-grid pixel renderer for both orbital megastructures.
// Reads exact DOM/SVG corridor splines so interactive targets stay locked 1:1.
export function installShipyard() {
  const map = element('station-map')
  const screen = element('screen-game')
  const art = document.createElement('canvas')
  art.className = 'ship-cutaway'
  art.setAttribute('aria-hidden', 'true')
  let signature = ''

  function draw() {
    const nodes = Array.from(map.querySelectorAll<HTMLElement>('.room-cell'))
    const width = map.clientWidth
    const height = map.clientHeight
    if (!width || !height || !nodes.length) return
    const lines = Array.from(map.querySelectorAll<SVGPathElement>('.map-corridor'))
    const emergency = screen.getAttribute('data-emergency') || ''
    const quality = document.documentElement.getAttribute('data-quality') || 'High'
    const key = [
      width,
      height,
      G.map?.id,
      emergency,
      quality,
      ...nodes.map((n) => `${n.dataset.room}:${n.style.left}:${n.style.top}:${n.className}`),
      ...lines.map((p) => [p.getAttribute('class'), p.getAttribute('d')]),
    ].join('/')
    if (art.parentNode !== map) map.prepend(art)
    if (key === signature) return
    const c = art.getContext('2d', { alpha: false })
    if (!c) return
    c.imageSmoothingEnabled = false
    signature = key

    const ring = map.classList.contains('map-ring')
    const blackout = emergency === 'lights'
    const meltdown = emergency === 'reactor'
    const commsDown = emergency === 'comms'

    // One uniform physical pixel unit on both axes — never stretch modules or rings.
    const unit = Math.max(0.85, Math.min(width / 540, height / 345, 2.55))
    const w = (art.width = Math.max(240, Math.round(width / unit)))
    const h = (art.height = Math.max(180, Math.round(height / unit)))
    // Lock orbital center to the rendered station nodes so radar/gyro stay dead-center across breakpoints.
    let sumX = 0
    let sumY = 0
    for (const node of nodes) {
      sumX += (parseFloat(node.style.left) * w) / 100
      sumY += (parseFloat(node.style.top) * h) / 100
    }
    const cx = Math.round(sumX / nodes.length)
    const cy = Math.round(sumY / nodes.length)
    const berth = Math.floor(Math.min(unit * 46, height * 0.135, width * 0.105))
    map.style.setProperty('--berth', Math.max(34, berth) + 'px')
    // Keep compact module scale balanced across desktop, narrow portrait, and short landscape.
    const modScale = Math.max(0.54, Math.min(0.96, Math.min(w / 545, h / 335)))
    map.style.setProperty('--mod-half', Math.round(25 * modScale * unit) + 'px')

    const dark = '#040919'
    const ink = '#101d35'
    const hullDark = '#1a2842'
    const steel = blackout ? '#35465f' : '#586e8d'
    const steelHi = blackout ? '#4f647f' : '#96b3ca'
    const edge = blackout ? '#647d99' : '#b9d4e6'
    const shadow = '#0b1426'
    const aqua = '#74f7ea'
    const amber = '#ffbe66'
    const hot = '#f26b54'
    const crimson = '#ff4242'
    const mint = '#78efb0'
    const cobalt = '#7cb8ff'
    const violet = '#c997ff'

    let seed = ring ? 907 : 419
    function rnd(n: number) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 4294967296) * n)
    }

    const r = (x: number, y: number, a: number, b: number, color: string) => {
      c.fillStyle = color
      c.fillRect(Math.round(x), Math.round(y), Math.round(a), Math.round(b))
    }

    function disk(x: number, y: number, radius: number, color: string, aspect = 1) {
      const rr = Math.max(0, Math.round(radius))
      const dy = Math.floor(rr * aspect)
      for (let i = -dy; i <= dy; i++) {
        const dx = Math.round(Math.sqrt(Math.max(0, rr * rr - (i / aspect) ** 2)))
        r(x - dx, y + i, 2 * dx + 1, 1, color)
      }
    }

    function ringStroke(x: number, y: number, radius: number, color: string, step = 1, dash = 0) {
      const segs = Math.max(24, Math.round(radius * Math.PI * 2))
      for (let i = 0; i < segs; i++) {
        if (dash && i % (dash * 2) >= dash) continue
        const a = (i / segs) * Math.PI * 2
        r(x + Math.cos(a) * radius, y + Math.sin(a) * radius, step, step, color)
      }
    }

    function wire(x: number, y: number, X: number, Y: number, color: string, size = 1) {
      const n = Math.max(Math.abs(X - x), Math.abs(Y - y), 1)
      const half = Math.floor(size / 2)
      for (let i = 0; i <= n; i++) {
        r(x + ((X - x) * i) / n - half, y + ((Y - y) * i) / n - half, size, size, color)
      }
    }

    function octagon(x: number, y: number, rad: number, color: string) {
      const cut = Math.round(rad * 0.42)
      for (let i = -rad; i <= rad; i++) {
        const over = Math.max(0, Math.abs(i) - (rad - cut))
        const span = rad - over
        r(x - span, y + i, span * 2, 1, color)
      }
    }

    function panel(x: number, y: number, a: number, b: number, color = steel, lit = edge) {
      r(x - 1, y - 1, a + 2, b + 3, dark)
      r(x, y + 1, a, b, ink)
      r(x, y, a, b, color)
      r(x, y, a, 1, lit)
      r(x, y, 1, b, '#ffffff22')
      r(x + a - 1, y + 1, 1, b - 1, '#02071470')
      r(x + 1, y + b - 1, a - 2, 1, '#02071488')
    }

    function windows(x: number, y: number, n: number, light = amber) {
      r(x - 1, y - 1, n * 4 + 1, 4, dark)
      for (let i = 0; i < n; i++) {
        const lit = blackout ? rnd(7) === 0 : rnd(5) !== 0
        r(x + i * 4, y, 2, 2, lit ? light : '#25334b')
      }
    }

    function solarWing(x: number, y: number, dir: number, cols: number, heightPx = 22) {
      const strutLen = cols * 12 + 12
      wire(x, y, x + dir * strutLen, y, dark, 5)
      wire(x, y, x + dir * strutLen, y, steel, 3)
      wire(x, y, x + dir * strutLen, y, steelHi, 1)
      for (let i = 0; i < cols; i++) {
        const px = dir > 0 ? x + 8 + i * 12 : x - 18 - i * 12
        const py = y - Math.floor(heightPx / 2)
        panel(px, py, 10, heightPx, blackout ? '#17233b' : '#1e325d', blackout ? '#3f5a80' : '#73a0d4')
        for (let row = 2; row < heightPx - 3; row += 4) {
          r(px + 1, py + row, 8, 3, row === 2 && !blackout ? '#386ea8' : '#101f3d')
          r(px + 4, py + row, 1, 3, blackout ? '#2d4466' : '#5e88b8')
        }
      }
      const tipX = x + dir * (strutLen + 1)
      r(tipX - 1, y - 1, 3, 3, blackout ? '#5c4138' : meltdown ? crimson : aqua)
    }

    function spire(x: number, y: number, len: number, tip = hot) {
      r(x - 1, y - len, 3, len, dark)
      r(x, y - len, 1, len, steelHi)
      r(x - 3, y - Math.round(len * 0.55), 7, 2, steel)
      r(x - 2, y - Math.round(len * 0.8), 5, 1, steelHi)
      r(x - 1, y - len - 1, 3, 2, tip)
      panel(x - 2, y - 3, 5, 5, hullDark, steel)
    }

    function beacon(x: number, y: number, color: string) {
      r(x - 2, y - 2, 5, 5, dark)
      r(x - 1, y - 1, 3, 3, color)
      r(x, y, 1, 1, '#ffffff')
    }

    function coreTurbine(x: number, y: number, rad: number, glow: string, inner: string) {
      disk(x, y + 2, rad + 2, dark)
      disk(x, y, rad + 1, steelHi)
      disk(x, y, rad, steel)
      disk(x, y, Math.max(2, rad - 2), shadow)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6
        wire(
          x + Math.cos(a) * (rad - 2),
          y + Math.sin(a) * (rad - 2),
          x + Math.cos(a) * (rad * 0.56),
          y + Math.sin(a) * (rad * 0.56),
          i % 2 ? steel : glow,
          2,
        )
      }
      disk(x, y, Math.max(2, Math.round(rad * 0.54)), dark)
      disk(x, y, Math.max(2, Math.round(rad * 0.44)), glow)
      disk(x, y, Math.max(1, Math.round(rad * 0.28)), inner)
      disk(x, y, Math.max(1, Math.round(rad * 0.14)), '#fff7e2')
    }

    // --- 1. Full-screen symmetric deep-space tactical viewport backdrop ---
    c.fillStyle = blackout ? '#02040a' : ring ? '#040715' : '#030814'
    c.fillRect(0, 0, w, h)

    // Stepped concentric cosmic glow centered dead on (cx, cy). Zero corner planet slices.
    const maxR = Math.hypot(cx, cy)
    const skyBands = meltdown
      ? [
          [0.92, '#100612'],
          [0.68, '#1a0a16'],
          [0.44, '#240f19'],
          [0.24, '#2f1419'],
        ]
      : blackout
        ? [
            [0.85, '#040812'],
            [0.55, '#070d1b'],
          ]
        : ring
          ? [
              [0.95, '#070a1c'],
              [0.72, '#0c1029'],
              [0.48, '#121536'],
              [0.28, '#181a40'],
            ]
          : [
              [0.95, '#050c1d'],
              [0.72, '#081529'],
              [0.48, '#0c1e36'],
              [0.28, '#112945'],
            ]
    for (const [frac, color] of skyBands) {
      disk(cx, cy, maxR * (frac as number), color as string)
    }

    // Subtle deep-space blueprint dot matrix for tactical viewport cohesion.
    const gridStep = Math.max(20, Math.round(28 * modScale))
    for (let gx = cx % gridStep; gx < w; gx += gridStep) {
      for (let gy = cy % gridStep; gy < h; gy += gridStep) {
        r(gx, gy, 1, 1, blackout ? '#13203344' : '#2f507444')
      }
    }

    // Crisp symmetrical orbital starfield (seeded deterministically per map).
    const starCount = quality === 'Low' ? Math.round((w * h) / 420) : Math.round((w * h) / 180)
    const starPalette = blackout
      ? ['#2d3a52', '#445773', '#233044']
      : ring
        ? ['#6e7ea3', '#bccbe8', '#7d68a6', '#5678a8', '#e5c6ff']
        : ['#5e7898', '#c6e2f5', '#5287a6', '#84f0e8', '#466185']
    for (let i = 0; i < starCount; i++) {
      const x = rnd(w)
      const y = rnd(h)
      const tone = starPalette[rnd(starPalette.length)]
      r(x, y, 1, 1, tone)
      if (!blackout && rnd(48) === 0) {
        r(x - 2, y, 5, 1, ring ? '#b9a8ff66' : '#8fdcff66')
        r(x, y - 2, 1, 5, ring ? '#b9a8ff66' : '#8fdcff66')
        r(x, y, 1, 1, '#f4fbff')
      }
    }

    // Subtle symmetrical radar range rings and cardinal azimuth ticks around (cx, cy).
    const radarBase = Math.min(w, h)
    const tickTone = meltdown ? '#ff645448' : ring ? '#7b95c43a' : '#65b4c83a'
    const hairline = meltdown ? '#ff645424' : '#709bc222'
    for (let gx = 0; gx < w; gx += 4) r(gx, cy, 2, 1, hairline)
    for (let gy = 0; gy < h; gy += 4) r(cx, gy, 1, 2, hairline)
    ringStroke(cx, cy, Math.round(radarBase * 0.24), tickTone, 1, 3)
    ringStroke(cx, cy, Math.round(radarBase * 0.42), tickTone, 1, 5)
    ringStroke(cx, cy, Math.round(radarBase * 0.54), tickTone, 1, 2)
    // Symmetrical 12-o'clock / 30° degree ticks on outer tactical ring.
    const outerTickR = Math.round(radarBase * 0.42)
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6
      wire(
        cx + Math.cos(a) * (outerTickR - 4),
        cy + Math.sin(a) * (outerTickR - 4),
        cx + Math.cos(a) * (outerTickR + 4),
        cy + Math.sin(a) * (outerTickR + 4),
        i % 3 === 0 ? (meltdown ? '#ff7c6888' : '#8fd8e866') : tickTone,
        1,
      )
    }

    // --- 2. Map-specific symmetric outer structural rings & trusses ---
    if (ring) {
      const innerGyro = Math.round(Math.min(w, h) * 0.16)
      // Radial tension trusses from central gyroscope to every room module.
      for (const node of nodes) {
        const nx = (parseFloat(node.style.left) * w) / 100
        const ny = (parseFloat(node.style.top) * h) / 100
        wire(cx, cy, nx, ny, dark, 5)
        wire(cx, cy, nx, ny, blackout ? '#182438' : '#253854', 3)
        wire(cx, cy, nx, ny, blackout ? '#2d415e' : '#4a6a8c', 1)
      }
      // Subtle hollow gyroscope rings centered dead inside the orbital ring.
      ringStroke(cx, cy, innerGyro + 5, dark, 3, 0)
      ringStroke(cx, cy, innerGyro + 5, blackout ? '#2c3d59' : '#4e6f91', 1, 2)
      ringStroke(cx, cy, innerGyro, dark, 2, 0)
      ringStroke(cx, cy, innerGyro, meltdown ? hot : blackout ? '#354966' : aqua, 1, 4)
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        const bx = cx + Math.cos(a) * (innerGyro + 5)
        const by = cy + Math.sin(a) * (innerGyro + 5)
        r(bx - 1, by - 1, 3, 3, i % 2 === 0 ? (meltdown ? crimson : amber) : '#466180')
      }
    }

    // --- 3. Pressure corridors & elevated Security <-> Communications bridge ---
    for (const path of lines) {
      const length = path.getTotalLength()
      if (!length) continue
      const count = Math.ceil(length * 3.5)
      const points = Array.from({ length: count + 1 }, (_, i) => {
        const p = path.getPointAtLength((i * length) / count)
        return [(p.x * w) / 100, (p.y * h) / 100]
      })
      const off = path.classList.contains('is-sealed')
      const isBridge = path.classList.contains('is-bridge')
      const bridgeDown = path.classList.contains('is-bridge-down')
      const isActive = path.classList.contains('active')
      const lightColor = off || bridgeDown
        ? hot
        : isBridge
          ? aqua
          : isActive
            ? aqua
            : meltdown
              ? crimson
              : ring
                ? amber
                : '#80c5e8'
      const size = Math.max(4, Math.round((isBridge ? 7 : ring ? 12 : 9) * modScale))

      // Mirrored structural radiator fins protruding cleanly from corridor midpoints.
      if (!isBridge && points.length > 10) {
        const mid = Math.round(count * 0.5)
        const [mx, my] = points[mid]
        const dx = points[mid + 1][0] - mx
        const dy = points[mid + 1][1] - my
        const step = Math.hypot(dx, dy) || 1
        // Always point outward from station center for guaranteed bilateral symmetry.
        let nx = -dy / step
        let ny = dx / step
        if (nx * (mx - cx) + ny * (my - cy) < 0) {
          nx = -nx
          ny = -ny
        }
        const tx = dx / step
        const ty = dy / step
        const finLen = Math.round((ring ? 18 : 13) * modScale)
        if (ring) {
          for (const offset of [-10, 0, 10]) {
            const sx = mx + tx * offset * modScale
            const sy = my + ty * offset * modScale
            wire(sx, sy, sx + nx * finLen, sy + ny * finLen, dark, 5)
            wire(sx, sy, sx + nx * finLen, sy + ny * finLen, steel, 3)
            wire(sx, sy, sx + nx * finLen, sy + ny * finLen, edge, 1)
            r(sx + nx * finLen - 1, sy + ny * finLen - 1, 2, 2, offset === 0 ? (meltdown ? crimson : aqua) : amber)
          }
        } else {
          for (const sideSign of [-1, 1]) {
            wire(mx, my, mx + nx * sideSign * finLen, my + ny * sideSign * finLen, dark, 4)
            wire(mx, my, mx + nx * sideSign * finLen, my + ny * sideSign * finLen, steel, 2)
            r(mx + nx * sideSign * finLen - 1, my + ny * sideSign * finLen - 1, 2, 2, meltdown ? crimson : aqua)
          }
        }
      }

      // Stepped armored tube body.
      for (const [delta, rx, tint] of [
        [3, size + 2, dark],
        [1, size + 1, ink],
        [0, size, dark],
        [-1, size - 1, isBridge && bridgeDown ? '#3c262a' : steel],
        [0, Math.max(2, size - 3), isBridge && bridgeDown ? '#1f161b' : '#25354e'],
      ] as const) {
        for (const [x, y] of points) r(x - rx, y - rx + delta, 2 * rx, 2 * rx, tint)
      }

      // Bulkhead collars, rail pips, and sealed / offline hazard stripes.
      let distance = 0
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i]
        const dx = x - points[i - 1][0]
        const dy = y - points[i - 1][1]
        const l = Math.hypot(dx, dy)
        if (!l) continue
        distance += l
        const cross = (a: number, b: number, tint: string) =>
          wire(x + (a * dy) / l, y - (a * dx) / l, x + (b * dy) / l, y - (b * dx) / l, tint)
        if (distance % Math.round(14 * modScale + 4) < l) {
          cross(-size - 1, size + 1, dark)
          cross(-size + 1, size - 1, steel)
          cross(size - 2, size, steelHi)
        }
        for (const k of [-1, 1]) {
          const edgeColor = bridgeDown
            ? distance % 14 < 7 ? hot : '#251a1e'
            : distance % 12 < 5 ? lightColor : '#1f3047'
          cross(k * (size - 2), k * (size - 1), edgeColor)
        }
        if (bridgeDown) {
          if (distance % 16 < 4) cross(-size + 2, size - 2, hot)
        } else if (distance % 9 < 3) {
          r(x - 1, y - 1, 2, 1, blackout ? '#3b4e68' : lightColor)
        }
        if (off && !bridgeDown && Math.abs(i - count / 2) < 3) {
          cross(-size - 1, size + 1, hot)
        }
      }
      // Emphasize powered bridge end-collars clearly.
      if (isBridge && points.length > 2) {
        const [sx, sy] = points[0]
        const [ex, ey] = points[points.length - 1]
        const lamp = bridgeDown ? crimson : aqua
        beacon(sx, sy, lamp)
        beacon(ex, ey, lamp)
      }
    }

    // --- 4. Central command hub / ring bridge relay pylon at exact (cx, cy) ---
    if (ring) {
      const bridgeEl = lines.find((p) => p.classList.contains('is-bridge'))
      const bridgeOffline = Boolean(bridgeEl?.classList.contains('is-bridge-down'))
      const pyR = Math.max(9, Math.round(15 * modScale))
      octagon(cx, cy + 2, pyR + 2, dark)
      octagon(cx, cy, pyR + 1, steelHi)
      octagon(cx, cy, pyR, hullDark)
      octagon(cx, cy, Math.max(5, pyR - 3), '#112238')
      coreTurbine(cx, cy, Math.max(5, Math.round(pyR * 0.62)), bridgeOffline ? hot : meltdown ? crimson : aqua, bridgeOffline ? '#5c1f24' : '#d5ffff')
      for (const d of [-1, 1]) {
        beacon(cx + d * (pyR + 2), cy, bridgeOffline ? crimson : amber)
      }
    } else {
      const hubR = Math.max(20, Math.round(35 * modScale))
      // Symmetrical armored outer bastion ring.
      octagon(cx, cy + 3, hubR + 3, dark)
      octagon(cx, cy, hubR + 2, edge)
      octagon(cx, cy, hubR, steel)
      octagon(cx, cy, hubR - 3, hullDark)
      octagon(cx, cy, Math.round(hubR * 0.72), ink)
      // 6 flush radial airlock ports aimed straight at the 6 symmetric modules.
      for (const node of nodes) {
        const nx = (parseFloat(node.style.left) * w) / 100
        const ny = (parseFloat(node.style.top) * h) / 100
        const ang = Math.atan2(ny - cy, nx - cx)
        const px = cx + Math.cos(ang) * (hubR - 1)
        const py = cy + Math.sin(ang) * (hubR - 1)
        r(px - 3, py - 3, 7, 7, dark)
        r(px - 2, py - 2, 5, 5, steelHi)
        r(px - 1, py - 1, 3, 3, meltdown ? crimson : blackout ? '#3a4f6b' : aqua)
      }
      // Symmetrical twin horizontal command stabilizers.
      for (const d of [-1, 1]) {
        const sx = cx + d * (hubR + 2)
        panel(d > 0 ? sx : sx - 12, cy - 5, 12, 10, '#3e5573', steelHi)
        r(d > 0 ? sx + 2 : sx - 9, cy - 2, 6, 4, meltdown ? crimson : aqua)
      }
      coreTurbine(cx, cy, Math.round(hubR * 0.62), meltdown ? crimson : blackout ? '#38627a' : aqua, meltdown ? '#ffb870' : '#4a9ec0')
      coreTurbine(cx, cy, Math.round(hubR * 0.3), meltdown ? amber : '#c2fff5', ink)
    }

    // --- 5. Bold symmetric pixel-art station modules ---
    for (const node of nodes) {
      const id = node.dataset.room || ''
      const x = Math.round((parseFloat(node.style.left) * w) / 100)
      const y = Math.round((parseFloat(node.style.top) * h) / 100)
      const isCurrent = node.classList.contains('current')
      const isLocked = node.classList.contains('locked')

      c.save()
      c.translate(x, y)
      c.scale(modScale, modScale)

      const accent =
        (
          {
            Lab: aqua,
            Reactor: hot,
            Security: cobalt,
            Storage: amber,
            MedBay: mint,
            Communications: violet,
          } as Record<string, string>
        )[id] || aqua
      const modGlow = meltdown && id === 'Reactor' ? crimson : blackout && !isCurrent ? '#4d6784' : accent
      const halfW = id === 'Storage' ? 54 : id === 'Lab' ? 49 : id === 'Reactor' ? 41 : 44

      // Exterior symmetrical wings, solar arrays, and masts mirrored across the vertical centerline.
      if (id === 'Reactor' || (ring && id === 'MedBay') || (!ring && id === 'Security')) {
        solarWing(-halfW + 2, id === 'Reactor' && !ring ? 4 : 0, -1, 2, id === 'Reactor' && !ring ? 16 : 20)
        solarWing(halfW - 2, id === 'Reactor' && !ring ? 4 : 0, 1, 2, id === 'Reactor' && !ring ? 16 : 20)
      } else {
        const out = x < cx ? -1 : 1
        solarWing(out * (halfW - 2), 0, out, 2, 20)
      }
      if (id === 'Communications') {
        spire(-28, -16, 18, commsDown ? crimson : violet)
        spire(28, -16, 18, commsDown ? crimson : violet)
      }
      if (id === 'Security') {
        spire(-24, -18, 13, cobalt)
        spire(24, -18, 13, cobalt)
      }
      if (id === 'Reactor') {
        spire(-22, -21, 10, meltdown ? crimson : amber)
        spire(22, -21, 10, meltdown ? crimson : amber)
      }

      // Module drop shadow & crisp chamfered pressure hull.
      for (let i = -24; i <= 24; i++) {
        const span =
          id === 'Reactor'
            ? Math.floor(Math.sqrt(Math.max(0, 780 - i * i)) * 1.42)
            : halfW - Math.max(0, Math.abs(i) - 11)
        r(-span - 2, i + 3, 2 * span + 4, 5, dark)
        r(-span - 1, i, 2 * span + 2, 2, ink)
        r(-span, i, span * 2, 1, i < -22 ? edge : i % 8 === 0 ? shadow : steel)
        r(2 - span, i, span * 2 - 4, 1, i < -18 ? ink : i < 18 ? shadow : '#263850')
        if (Math.abs(i) < 15) r(4 - span, i, span * 2 - 8, 1, i % 7 === 0 ? '#1e2c44' : '#142034')
      }

      // Current / Locked hull highlight border strip.
      if (isCurrent || isLocked) {
        const frameColor = isLocked ? hot : '#98ffe7'
        r(-halfW + 10, -24, (halfW - 10) * 2, 2, frameColor)
        r(-halfW + 10, 23, (halfW - 10) * 2, 2, frameColor)
      }

      // Symmetrical side airlock collars.
      for (const side of [-1, 1]) {
        const px = side * (halfW - 4) - 5
        panel(px, -11, 10, 22, '#3a4f69', steelHi)
        for (let i = -7; i <= 5; i += 4) r(px + 2, i, 6, 2, dark)
        r(side * (halfW - 4) - 1, -6, 3, 12, isLocked ? hot : modGlow)
      }

      // Distinct architectural silhouette per room.
      if (id === 'Lab') {
        for (let j = -2; j <= 2; j++) {
          const tx = j * 14
          const th = j === 0 ? 34 : Math.abs(j) === 1 ? 30 : 25
          const ty = 12 - th
          panel(tx - 5, ty, 11, th, blackout ? '#132a33' : '#164b5c', modGlow)
          r(tx - 4, ty + 2, 8, th - 4, blackout ? '#1a3f4a' : '#268591')
          r(tx - 3, ty + 3, 2, th - 6, blackout ? '#2f5f69' : '#85efe5')
          r(tx - 5, ty + 5, 11, 2, steelHi)
          r(tx - 5, ty + th - 6, 11, 2, ink)
        }
        panel(-26, 10, 52, 9, hullDark, steelHi)
        windows(-22, 13, 11, modGlow)
      } else if (id === 'Reactor') {
        for (const d of [-1, 1]) {
          for (const gy of [-12, 0, 12]) {
            panel(d * 27 - 7, gy - 4, 14, 8, blackout ? '#4a2920' : '#a84f32', blackout ? '#7a4836' : '#ffc170')
            windows(d * 27 - 5, gy - 2, 3, meltdown ? crimson : amber)
          }
        }
        coreTurbine(0, 0, 22, meltdown ? crimson : hot, meltdown ? '#fff0c8' : amber)
        coreTurbine(0, 0, 11, amber, '#fff6d6')
      } else if (id === 'Security') {
        for (const d of [-1, 1]) {
          disk(d * 22, -20, 7, dark)
          disk(d * 22, -20, 6, steelHi)
          disk(d * 22, -21, 4, '#243a59')
          r(d * 22 - 1, -22, 2, 2, modGlow)
        }
        for (let i = -2; i <= 2; i++) {
          const sx = i * 13 - 6
          const sy = -10 + Math.abs(i) * 2
          panel(sx, sy, 12, 13, hullDark, steelHi)
          panel(sx + 1, sy + 2, 10, 6, '#142f54', modGlow)
          r(sx + 2, sy + 4, 8, 2, modGlow)
        }
        panel(-12, -19, 24, 9, hullDark, edge)
        windows(-10, -16, 5, modGlow)
        coreTurbine(0, 11, 7, modGlow, '#d9ecff')
      } else if (id === 'Storage') {
        // Overhead symmetric twin gantry beam.
        panel(-44, -21, 88, 5, '#8c5637', amber)
        for (let k = -40; k < 40; k += 8) wire(k, -17, k + 3, -21, dark, 2)
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 2; j++) {
            const bx = i * 20 - 38
            const by = j * 15 - 12
            const crateColor = (i + j) % 3 === 0 ? '#3a647a' : '#a85e3a'
            panel(bx, by, 17, 12, blackout ? '#333b4a' : crateColor, blackout ? '#61718a' : '#ffd18a')
            for (let k = 2; k < 15; k += 4) r(bx + k, by + 2, 2, 8, '#382226')
            r(bx + 1, by + 4, 15, 1, amber)
          }
        }
        wire(-28, -16, -28, 12, steelHi, 1)
        wire(28, -16, 28, 12, steelHi, 1)
        beacon(0, 15, modGlow)
      } else if (id === 'MedBay') {
        for (const d of [-1, 1]) {
          for (const gy of [-10, 4]) {
            panel(d * 25 - 10, gy - 5, 20, 10, blackout ? '#495c66' : '#8cb3bc', '#efffff')
            r(d * 25 - 7, gy - 3, 9, 5, '#1d5d56')
            r(d * 25 + 4, gy - 3, 3, 5, '#ecffff')
          }
        }
        panel(-13, -15, 26, 28, '#13343b', mint)
        r(-4, -11, 8, 20, modGlow)
        r(-10, -5, 20, 8, modGlow)
      } else {
        // Communications — massive symmetric parabolic dish on stepped hexagonal pedestal.
        panel(-24, 5, 48, 14, hullDark, steelHi)
        windows(-20, 10, 10, modGlow)
        disk(0, -6, 27, dark, 0.56)
        disk(0, -8, 26, ink, 0.56)
        disk(0, -10, 25, steelHi, 0.54)
        disk(0, -11, 21, blackout ? '#2d3b54' : '#536a96', 0.52)
        for (let i = -18; i <= 18; i += 6) wire(i, -19, 0, -6, edge, 1)
        wire(-14, -7, 0, -29, edge, 1)
        wire(14, -7, 0, -29, edge, 1)
        wire(0, -7, 0, -29, '#f0f7ff', 2)
        disk(0, -29, 3, commsDown ? crimson : modGlow)
        if (!blackout && !commsDown) {
          ringStroke(0, -29, 7, '#c997ff66', 1, 2)
        }
      }

      // Symmetrical bottom docking status lamps.
      for (const d of [-1, 1]) {
        const lx = d * (halfW - 15)
        panel(lx - 4, 15, 8, 6, '#394c66', steelHi)
        r(lx - 2, 17, 4, 2, isLocked ? hot : modGlow)
      }

      c.restore()
    }

    map.classList.add('shipyard')
  }

  new ResizeObserver(draw).observe(map)
  new MutationObserver(draw).observe(screen, { attributes: true, attributeFilter: ['data-emergency'] })
  window.addEventListener('station-rendered', draw)
}
