import { element } from './game'

// Rasterise the same splines as the route planner, with one physical unit
// for both axes. The moving crew, controls and private routes stay in DOM.
export function installShipyard() {
  const map = element('station-map')
  const art = document.createElement('canvas')
  art.className = 'ship-cutaway'
  art.setAttribute('aria-hidden', 'true')
  let signature = ''
  function draw() {
    const nodes = Array.from(map.querySelectorAll<HTMLElement>('.room-cell'))
    const width = map.clientWidth,
      height = map.clientHeight
    if (!width || !height || !nodes.length) return
    const lines = Array.from(map.querySelectorAll<SVGPathElement>('.map-corridor'))
    const key = [
      width,
      height,
      G.map?.id,
      ...lines.map((p) => [p.getAttribute('class'), p.getAttribute('d')]),
    ].join('/')
    if (art.parentNode !== map) map.prepend(art)
    if (key === signature) return
    const c = art.getContext('2d', { alpha: false })
    if (!c) return
    signature = key
    const ring = map.classList.contains('map-ring')
    const unit = Math.max(0.82, Math.min(width / 490, height / 290, 2.7))
    const w = (art.width = Math.round(width / unit)),
      h = (art.height = Math.round(height / unit))
    map.style.setProperty('--berth', Math.floor(Math.min(unit * 39, height * 0.117)) + 'px')
    const dark = '#040919',
      steel = '#627694',
      edge = '#acc4d7',
      ink = '#192741',
      shadow = '#0c152a',
      aqua = '#79faed',
      amber = '#ffba61',
      hot = '#ed6852'
    let seed = ring ? 737 : 232
    function rnd(n: number) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 4294967296) * n)
    }
    const r = (x: number, y: number, a: number, b: number, color: string) => {
      c.fillStyle = color
      c.fillRect(Math.round(x), Math.round(y), Math.round(a), Math.round(b))
    }
    function disk(x: number, y: number, radius: number, color: string, aspect = 1) {
      const dy = Math.floor(radius * aspect)
      for (let i = -dy; i <= dy; i++) {
        const dx = Math.round(Math.sqrt(Math.max(0, radius ** 2 - (i / aspect) ** 2)))
        r(x - dx, y + i, 2 * dx + 1, 1, color)
      }
    }
    function wire(x: number, y: number, X: number, Y: number, color: string, size = 1) {
      const n = Math.max(Math.abs(x - X), Math.abs(y - Y), 1)
      for (let i = 0; i <= n; i++) r(x + ((X - x) * i) / n, y + ((Y - y) * i) / n, size, size, color)
    }
    function panel(x: number, y: number, a: number, b: number, color = steel, lit = edge) {
      r(x - 1, y - 1, a + 2, b + 4, dark)
      r(x, y + 1, a, b + 1, ink)
      r(x, y, a, b, color)
      r(x, y, a, 1, lit)
      r(x, y, 1, b, '#ffffff25')
      r(x + a - 1, y + 1, 1, b - 1, '#01061855')
      r(x + 1, y + b - 1, a - 2, 1, '#03081b66')
    }
    function windows(x: number, y: number, n: number, light = amber) {
      r(x - 1, y - 1, n * 4 + 1, 4, dark)
      for (let i = 0; i < n; i++) r(x + i * 4, y, 2, 2, rnd(4) ? light : '#384865')
    }
    function array(x: number, y: number, d: number, n: number) {
      wire(x, y, x + d * (n * 16 + 20), y - 6, ink, 4)
      wire(x, y, x + d * (n * 16 + 20), y - 6, edge)
      for (let i = 0; i < n; i++) {
        const X = x + d * (i * 16 + 26) - 7,
          Y = y - 17 - i * 2
        panel(X, Y, 14, 29, '#253369', '#8da4d4')
        for (let j = 0; j < 6; j++) {
          r(X + 1, Y + 2 + j * 4, 12, 3, j === 1 ? '#497bb7' : '#16274d')
          r(X + 6, Y + 2 + j * 4, 1, 3, '#6282b0')
        }
      }
    }
    const sky = c.createLinearGradient(0, 0, w, h)
    sky.addColorStop(0, ring ? '#211937' : '#071e33')
    sky.addColorStop(0.38, '#05091a')
    sky.addColorStop(0.8, '#0c1026')
    sky.addColorStop(1, '#2d2244')
    c.fillStyle = sky
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < (w * h) / 165; i++) {
      const x = rnd(w),
        y = rnd(h)
      r(x, y, 1, 1, ['#67768e', '#bccbe2', '#524573', '#42557e', '#3d3364'][rnd(5)])
      if (!rnd(32)) {
        r(x - 2, y, 5, 1, '#a2d9ff70')
        r(x, y - 2, 1, 5, '#a2d9ff70')
        r(x, y, 1, 1, 'white')
      }
    }
    for (let x = 0; x < w; x++) {
      const top = h * 0.84 + (w - x) * 0.24 + ((w - x) ** 2 / w) * 0.36
      r(x, top - 6, 1, 7, '#594364')
      r(x, top - 3, 1, 5, '#db947d')
      r(x, top, 1, 4, '#ffe6b4')
      r(x, top + 2, 1, h, '#325483')
      r(x, top + 5 + rnd(2), 1, h, '#1b2c52')
      for (let j = 0; j < 4; j++) r(x, top + 4 + rnd(60), rnd(9), 1, rnd(4) ? '#6985a7' : '#edb68d')
    }
    // Secondary trusses are fixed to the pressure paths, including the
    // damaged section of the rim. They never join unconnected rooms.
    for (const path of lines) {
      const length = path.getTotalLength(),
        count = Math.ceil(length * 3)
      const points = Array.from({ length: count + 1 }, (_, i) => {
        const p = path.getPointAtLength((i * length) / count)
        return [(p.x * w) / 100, (p.y * h) / 100]
      })
      const off = path.classList.contains('is-sealed')
      const color = off ? hot : path.classList.contains('active') ? aqua : ring ? amber : '#83bad8'
      const bridge = ring && length > 55,
        size = bridge ? 6 : ring ? 14 : 10
      if (length > 24 && !bridge) {
        const index = Math.round(count * 0.5),
          [mx, my] = points[index]
        const dx = points[index + 1][0] - mx,
          dy = points[index + 1][1] - my
        const dir = Math.sign(dy * (mx - w / 2) - dx * (my - h / 2)) || 1
        const step = Math.hypot(dx, dy) || 1
        const X = (dy * dir) / step,
          Y = (-dx * dir) / step
        for (let i = -2; i <= 2; i++) {
          const span = ring ? 27 - Math.abs(i) * 2 : 20 - Math.abs(i) * 3
          const x = mx + Y * i * 8,
            y = my - X * i * 8
          wire(x, y, x + X * span, y + Y * span, dark, 7)
          wire(x, y, x + X * span, y + Y * span, steel, 4)
          wire(x, y, x + X * span, y + Y * span, edge)
          r(x + X * span, y + Y * span, 3, 2, i === 0 ? hot : amber)
        }
      }
      for (const [delta, rx, tint] of [
        [6, size + 2, dark],
        [3, size + 1, ink],
        [0, size, dark],
        [-1, size - 1, steel],
        [-1, size - 2, ink],
        [0, size - 4, '#384a61'],
      ] as const) {
        for (const [x, y] of points) r(x - rx, y - rx + delta, 2 * rx, 2 * rx, tint)
      }
      let distance = 0
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i],
          dx = x - points[i - 1][0],
          dy = y - points[i - 1][1],
          l = Math.hypot(dx, dy)
        if (!l) continue
        distance += l
        const cross = (a: number, b: number, color: string) =>
          wire(x + (a * dy) / l, y - (a * dx) / l, x + (b * dy) / l, y - (b * dx) / l, color)
        if (distance % 14 < l) {
          cross(-size - 1, size + 1, dark)
          cross(-size + 1, size - 2, steel)
          cross(size - 3, size, edge)
        }
        for (const k of [-1, 1]) {
          cross(k * (size - 3), k * (size - 2), distance % 12 < 5 ? color : '#27384b')
          if (distance % 24 < 4) cross(k * size, k * (size + 2), '#7991a7')
        }
        if (distance % 8 < 3) r(x, y, 2, 1, color)
        if (off && Math.abs(i - count / 2) < 2) cross(-size, size, hot)
      }
    }
    function turbine(x: number, y: number, n: number, light: string) {
      disk(x, y + 4, n + 2, dark)
      disk(x, y, n + 1, edge)
      disk(x, y, n, steel)
      disk(x, y, n - 2, shadow)
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8,
          dx = Math.sin(a),
          dy = Math.cos(a)
        wire(
          x + dx * (n - 2),
          y + dy * (n - 2),
          x + dx * (n * 0.54),
          y + dy * (n * 0.54),
          i % 2 ? steel : light,
          2,
        )
      }
      disk(x, y, n * 0.54, dark)
      disk(x, y, n * 0.43, light)
      disk(x, y, n * 0.3, ink)
      disk(x, y, n * 0.16, '#fff5df')
    }
    function antenna(x: number, y: number, len: number) {
      r(x - 1, y - len, 3, len, dark)
      r(x, y - len, 1, len, edge)
      r(x - 2, y - len + 6, 5, 2, steel)
      r(x - 1, y - len, 3, 2, hot)
      panel(x - 2, y - 5, 5, 7)
    }
    if (!ring) {
      const X = w * 0.5,
        Y = h * 0.49
      for (const d of [-1, 1]) {
        panel(X + d * 30 - 18, Y - 8, 36, 16)
        windows(X + d * 30 - 15, Y, 8, aqua)
        panel(X + d * 43 - 5, Y - 10, 10, 20, '#4e6582')
      }
      turbine(X, Y, 26, '#78caea')
      turbine(X, Y - 2, 13, amber)
      for (let i = 0; i < 9; i++) {
        let x = X,
          y = Y
        for (let j = 0; j < 16; j++) {
          const end = x + rnd(9) - 4
          wire(x, y, end, y + 2, i % 2 ? '#752844' : '#b64c59', i % 3 ? 1 : 2)
          x = end
          y += 2
        }
      }
    }
    for (const node of nodes) {
      const id = node.dataset.room
      const x = Math.round((parseFloat(node.style.left) * w) / 100),
        y = Math.round((parseFloat(node.style.top) * h) / 100)
      c.save()
      c.translate(x, y)
      const side = x < w / 2 ? -1 : 1
      const color = (
        {
          Lab: aqua,
          Reactor: hot,
          Security: '#84b9ff',
          Storage: amber,
          MedBay: '#82efa7',
          Communications: '#c895ff',
        } as Record<string, string>
      )[id!]
      const len = id === 'Storage' ? 60 : id === 'Reactor' ? 38 : id === 'Lab' ? 52 : 43
      if (ring && id === 'Reactor') {
        array(-23, -8, -1, 2)
        antenna(24, -20, 22)
      }
      if (ring && id === 'MedBay') array(30, 8, 1, 2)
      if (!ring && id === 'Security') {
        array(-25, -4, -1, 2)
        array(26, -4, 1, 2)
      }
      if (id === 'Lab' || id === 'Storage') array(side * 27, 1, side, ring ? 2 : 3)
      if (id === 'Security' || id === 'Communications') {
        for (let i = 0; i < 5; i++) antenna(-32 + i * 15, -14, 10 + rnd(24))
      }
      // Pressure skirt. Every row is stepped so the cuts survive integer zoom.
      for (let i = -26; i <= 26; i++) {
        const span =
          id === 'Reactor'
            ? Math.floor(Math.sqrt(900 - i * i) * 1.3)
            : len - Math.max(0, Math.abs(i) - 12)
        r(-span - 2, i + 3, 2 * span + 4, 7, dark)
        r(-span - 1, i, 2 * span + 2, 4, ink)
        r(-span, i, span * 2, 1, i < -24 ? edge : i % 7 ? steel : shadow)
        r(3 - span, i, span * 2 - 6, 1, i < -19 ? ink : i < 19 ? shadow : '#314259')
        if (Math.abs(i) < 16) r(5 - span, i, span * 2 - 10, 1, i % 8 ? '#26344c' : '#192639')
      }
      for (let j = -len + 16; j < len - 15; j += 11) {
        panel(j, -25, 10, 6, '#465570')
        panel(j, 19, 10, 6, '#40526b')
        r(j + 2, 21, 3, 1, edge)
        if (rnd(2)) windows(j, 26, 2)
      }
      for (const k of [-1, 1]) {
        panel(k * (len - 5) - 6, -13, 12, 26, '#415670')
        for (let i = -9; i < 10; i += 4) r(k * (len - 5) - 4, i, 8, 2, dark)
        r(k * (len - 5) - 2, -8, 3, 15, color)
      }
      if (id === 'Lab') {
        for (let j = -3; j <= 3; j++) {
          const x = j * 11,
            Y = -20 - Math.abs(j % 2) * 6
          panel(x - 5, Y, 11, 34, '#144658', aqua)
          r(x - 4, Y + 2, 8, 29, '#277c86')
          r(x - 3, Y + 3, 2, 26, '#73cdc7')
          for (let i = 0; i < 6; i++) r(x + rnd(5) - 2, Y + 7 + rnd(18), 2, 3, rnd(2) ? aqua : '#214858')
          r(x - 5, Y + 6, 11, 2, edge)
          r(x - 5, Y + 28, 11, 2, ink)
        }
        panel(-21, 9, 42, 10)
        windows(-17, 11, 9, aqua)
      } else if (id === 'Reactor') {
        for (const d of [-1, 1]) {
          for (let j = -1; j < 2; j++) {
            panel(26 * d - 8, j * 12 - 6, 16, 10, '#b95838', '#ffc170')
            windows(26 * d - 6, j * 12 - 3, 3)
          }
        }
        turbine(0, -2, 25, hot)
        turbine(0, -3, 15, amber)
        disk(0, -3, 5, '#fff3be')
      } else if (id === 'Security') {
        for (let i = -2; i <= 2; i++) {
          const y = -15 + Math.abs(i) * 5
          panel(i * 14 - 7, y, 14, 15)
          panel(i * 14 - 6, y + 2, 12, 7, '#18365a', color)
          r(i * 14 - 4, y + 4, 8, 2, color)
          windows(i * 14 - 4, y + 11, 2)
        }
        panel(-15, -29, 30, 17)
        windows(-12, -25, 6, color)
        panel(-10, -36, 20, 7)
        turbine(0, 10, 8, color)
      } else if (id === 'Storage') {
        for (let i = 0; i < 5; i++)
          for (let j = 0; j < 2; j++) {
            const X = i * 18 - 44,
              Y = j * 17 - 19
            if (i === 2 && j) continue
            panel(X, Y, 15, 14, i === 3 ? '#3e677d' : '#ac603b', '#ffd180')
            for (let k = 1; k < 14; k += 4) r(X + k, Y + 2, 2, 10, '#502f34')
            r(X + 1, Y + 4, 13, 1, amber)
          }
        panel(-48, -24, 96, 5, '#996242', amber)
        for (let k = -45; k < 45; k += 6) wire(k, -21, k + 2, -24, dark, 2)
        wire(2, -20, 2, 5, edge, 2)
        panel(-2, 3, 9, 5, amber)
      } else if (id === 'MedBay') {
        for (const d of [-1, 1]) {
          for (let j = -1; j < 2; j++) {
            panel(d * 23 - 10, j * 13 - 6, 20, 10, '#93b7c1', '#edfaffa')
            r(d * 23 - 7, j * 13 - 4, 9, 5, '#23675f')
            r(d * 23 + 4, j * 13 - 4, 3, 5, '#f3ffff')
          }
        }
        panel(-13, -16, 26, 29, '#17383f')
        r(-4, -13, 8, 22, color)
        r(-11, -6, 22, 8, color)
      } else {
        panel(-24, -3, 49, 19)
        windows(-18, 10, 9, color)
        disk(0, -9, 30, ink, 0.6)
        disk(0, -12, 30, edge, 0.57)
        disk(0, -13, 26, '#5e739f', 0.55)
        for (let i = -22; i < 24; i += 5) wire(i, -22, 0, -6, edge)
        disk(0, -8, 7, ink, 0.6)
        wire(-22, -7, 7, -34, edge)
        wire(18, -7, 7, -34, edge)
        wire(0, -8, 7, -34, '#fff', 2)
        disk(7, -34, 3, color)
      }
      for (let k = 0; k < 2; k++) {
        const d = k ? 1 : -1
        const reach = id === 'Reactor' ? 27 : len - 10
        panel(reach * d - 5, 10, 9, 10, '#465b75')
        r(reach * d - 3, 13, 5, 3, color)
        r(reach * d - 3, 17, 3, 1, edge)
      }
      if (ring && id === 'Communications') {
        for (let i = 0; i < 13; i++) {
          let x = 24,
            y = 16
          for (let j = 0; j < 7; j++) {
            const yy = y + rnd(7) - 3
            wire(x, y, x + 3, yy, i % 3 ? '#7b243d' : '#ed675a')
            x += 3
            y = yy
          }
        }
      }
      c.restore()
    }
    map.classList.add('shipyard')
  }
  new ResizeObserver(draw).observe(map)
  window.addEventListener('station-rendered', draw)
}
