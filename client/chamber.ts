// Fixed-resolution illustration of the same room in every hearing.
// No hidden game state, player positions or roles enter the projector.
export function buildChamber() {
  const panel = document.createElement('canvas')
  panel.className = 'chamber'
  panel.width = 166
  panel.height = 78
  panel.setAttribute('aria-hidden', 'true')
  const ctx = panel.getContext('2d')
  if (!ctx) return
  const dark = '#060e1b',
    rim = '#47647b',
    steel = '#1c344b',
    copper = '#f38b56',
    lamp = '#fcdb96',
    ice = '#99fff6'
  const tile = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x), Math.round(y), w, h)
  }
  const disc = (rx: number, ry: number, y: number, c: string) => {
    for (let i = -ry; i <= ry; i++) {
      const n = Math.floor(rx * Math.sqrt(1 - (i * i) / (ry * ry)))
      tile(83 - n, i + y, 2 * n + 1, 1, c)
    }
  }
  tile(0, 0, 166, 78, dark)
  for (let i = 0; i < 14; i++) {
    tile(12 * i, 10, 10, 34, steel)
    tile(12 * i, 14, 9, 23, '#0c182b')
    tile(12 * i + 2, 15, 2, 20, '#152c41')
    tile(12 * i + 1, 9, 8, 1, rim)
    for (let j = 0; j < 4; j++) tile(12 * i + j * 2, 39, 1, 1, j === i % 4 ? lamp : rim)
  }
  for (const flip of [false, true]) {
    ctx.save()
    if (flip) {
      ctx.translate(166, 0)
      ctx.scale(-1, 1)
    }
    for (let i = 0; i < 48; i++) {
      const y = 45 + Math.round(0.7 * i)
      tile(0, y, 83, 1, i % 10 === 5 ? dark : '#112438')
      tile(13 + i * 1.6, y, 2, 1, steel)
      tile(2 + i * 0.9, y, 3, 1, steel)
    }
    for (let k = 0; k < 4; k++) {
      for (let j = 0; j < 48; j++) {
        tile(j + 6 * k + 4, Math.sin((j * Math.PI) / 48) * (17 - k * 2) - 3 + k, 1, 3, dark)
        tile(
          j + 6 * k + 4,
          Math.sin((j * Math.PI) / 48) * (17 - k * 2) - 3 + k,
          1,
          1,
          k === 1 ? '#bd6447' : rim,
        )
      }
    }
    for (let y = 0; y < 45; y += 11) {
      tile(5, y, 11, 10, steel)
      tile(5, y, 11, 2, rim)
      tile(10, y + 3, 4, 5, dark)
      tile(12, y + 4, 1, 3, copper)
    }
    tile(30, 0, 46, 5, steel)
    tile(43, 5, 24, 1, copper)
    tile(44, 5, 22, 1, lamp)
    tile(57, 6, 2, 3, rim)
    for (const [x, y] of [
      [22, 33],
      [43, 26],
      [61, 22],
    ]) {
      tile(x, y, 15, 18, dark)
      tile(x + 1, y + 1, 13, 16, rim)
      tile(x + 2, y + 2, 11, 12, steel)
      tile(x + 2, y + 3, 11, 1, '#6994a6')
      tile(x + 4, y + 6, 7, 5, '#0f2235')
      tile(x + 4, y + 15, 2, 1, lamp)
    }
    ctx.restore()
  }
  disc(59, 15, 55, dark)
  disc(56, 15, 51, rim)
  disc(56, 15, 49, steel)
  disc(56, 15, 45, '#86bbb9')
  disc(55, 14, 45, '#18394a')
  disc(45, 11, 45, '#071625')
  disc(38, 9, 45, '#399790')
  disc(37, 8, 45, '#143744')
  disc(19, 5, 45, '#3dcac5')
  disc(16, 4, 45, '#1b666b')
  for (let j = 0; j < 26; j++) {
    const a = (2 * Math.PI * j) / 26
    tile(81 + 50 * Math.cos(a), 45 + 12 * Math.sin(a), 4, 1, j % 3 ? ice : lamp)
  }
  for (let j = 0; j < 16; j++) tile(68 + j * 2, 63, 1, 2, j % 5 === 0 ? lamp : dark)
  for (let i = 0; i < 27; i++) {
    tile(71 + i * 0.32, 18 + i, 24 - Math.floor(i * 0.64), 1, i % 2 ? '#34c8cf31' : '#66fff747')
  }
  disc(13, 13, 23, '#1f858c')
  disc(12, 12, 23, '#104258')
  for (let i = -11; i < 12; i++) {
    const span = Math.sqrt(12 * 12 - i * i)
    for (const k of [-1, -0.4, 0.4, 1]) tile(83 + span * k, 23 + i, 1, 1, ice)
    if (i % 5 === 0) tile(83 - span, 23 + i, Math.floor(span * 2), 1, '#53bfb8')
  }
  for (let j = -17; j <= 17; j++) tile(83 + j, 23 + j * 0.36, 1, 1, ice)
  tile(96, 26, 4, 3, copper)
  tile(97, 27, 2, 1, lamp)
  for (const x of [30, 49, 102, 121]) {
    const y = x === 30 || x === 121 ? 55 : 62
    tile(x - 1, y - 1, 17, 19, dark)
    tile(x, y, 15, 18, steel)
    tile(x + 1, y, 13, 1, rim)
    tile(x + 2, y + 3, 11, 8, dark)
    tile(x + 3, y + 4, 9, 5, '#1d535c')
    tile(x + 3, y + 10, 9, 1, ice)
    tile(x + 3, y + 13, 3, 2, lamp)
    tile(x + 8, y + 13, 4, 2, rim)
  }
  document.querySelector('.meeting-header')?.append(panel)
}

// A receiver at rest. The header LEDs animate separately when traffic arrives.
export function buildReceiver() {
  const panel = document.createElement('canvas')
  panel.className = 'receiver'
  panel.ariaHidden = 'true'
  panel.width = 136
  panel.height = 72
  const ctx = panel.getContext('2d')
  if (!ctx) return
  const tile = (x: number, y: number, w: number, h: number, tint: string) => {
    ctx.fillStyle = tint
    ctx.fillRect(Math.round(x), Math.round(y), w, h)
  }
  const dark = '#020916',
    steel = '#3e5972',
    edge = '#7997ab',
    light = '#a4faf2',
    hot = '#ed9865'
  for (let i = 0; i < 36; i++) tile((i * 57) % 136, (i * 7) % 54, 1, 1, i % 3 ? steel : light)
  for (const x of [27, 99]) {
    tile(x, 22, 10, 44, dark)
    tile(x + 2, 23, 6, 40, steel)
    tile(x + 3, 23, 2, 39, edge)
    for (let i = 0; i < 4; i++) tile(x + 2, 27 + i * 8, 6, 2, dark)
  }
  for (const [x, y, w, h, tint] of [
    [32, 19, 71, 48, dark],
    [34, 21, 67, 44, steel],
    [35, 22, 65, 2, edge],
    [37, 25, 61, 36, dark],
    [40, 28, 55, 18, '#143340'],
    [42, 30, 51, 2, '#275665'],
    [41, 48, 53, 11, '#172a43'],
  ] as const)
    tile(x, y, w, h, tint)
  for (let i = 0; i < 50; i++) tile(43 + i, 37, 1, 1, light)
  for (let i = 0; i < 4; i++) {
    tile(43 + i * 7, 50, 5, 7, dark)
    tile(44 + i * 7, 51, 3, 3, i === 0 ? hot : edge)
  }
  for (const x of [78, 88]) {
    tile(x - 4, 49, 9, 10, dark)
    tile(x - 3, 50, 7, 7, edge)
    tile(x - 1, 50, 2, 3, dark)
  }
  for (let i = 0; i < 20; i++) {
    tile(42 - i * 0.4, 19 - i, 3, 1, steel)
    tile(85 + i * 0.55, 19 - i, 2, 1, edge)
  }
  for (let i = 0; i < 9; i++) {
    const span = 1 + Math.floor(Math.sqrt(i * 13))
    tile(67 - span, i + 7, 2 * span, 1, i % 2 ? edge : steel)
  }
  tile(53, 5, 28, 3, light)
  tile(66, 14, 3, 5, steel)
  tile(66, 0, 3, 5, hot)
  for (const side of [-1, 1])
    for (let n = 0; n < 3; n++)
      for (let y = -7 - n * 4; y <= 7 + n * 4; y++) {
        tile(
          67 + side * (42 + 9 * n - y * y * 0.023),
          37 + y,
          2,
          2,
          n === 0 ? light : n === 1 ? '#449f9e' : steel,
        )
      }
  document.querySelector('.chat-transcript')?.prepend(panel)
}
