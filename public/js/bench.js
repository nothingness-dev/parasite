// Service orders are deterministic. Only the server issues live attempt IDs.
// The UI submits final dial positions or a short command trace, never a score.
;(function (root) {
  function order(kind, seed) {
    let state = seed >>> 0
    function pick(n) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return Math.floor((state * n) / 4294967296)
    }
    const seq = (n, k) => Array.from({ length: n }, () => pick(k))
    const perm = (n) => {
      const list = Array.from({ length: n }, (_, i) => i)
      for (let i = n - 1; i > 0; i--) {
        const j = pick(i + 1)
        ;[list[i], list[j]] = [list[j], list[i]]
      }
      return list
    }
    const data = { kind }
    switch (kind) {
      case 'wires':
        Object.assign(data, { pins: perm(4), relay: 1 + pick(3) })
        break
      case 'memory':
        Object.assign(data, { tapes: [seq(3, 4), seq(4, 4)], reverse: Boolean(pick(2)) })
        break
      case 'code':
        Object.assign(data, { tags: seq(3, 10), path: perm(3) })
        break
      case 'reboot':
        data.fault = pick(3)
        break
      case 'stabilize':
        Object.assign(data, { power: 5 + pick(4), heat: 2 + pick(3) })
        break
      case 'calibrate':
        Object.assign(data, { angles: [pick(3) + 1, pick(3) + 1], source: pick(4) })
        break
      case 'scan':
        Object.assign(data, { spectrum: seq(6, 5), sample: pick(6) })
        data.spectrum[data.sample] = 6
        break
      case 'encrypt':
        Object.assign(data, { blocks: perm(4), rotate: 1 + pick(3), flip: !!pick(2) })
        break
      case 'cleanse':
        data.sites = perm(9).slice(0, 4)
        break
      case 'restore':
        Object.assign(data, { channel: pick(3), frequency: 3 + pick(6), phase: 1 + pick(7) })
        break
      case 'delivery':
        data.first = pick(2)
        break
      default:
        throw Error('Unknown instrument')
    }
    return data
  }
  if (typeof module !== 'undefined') {
    module.exports = { order }
    return
  }
  function mount(el, d, submit, options = {}) {
    const checkpoint = options && options.checkpoint && options.checkpoint.kind === d.kind ? options.checkpoint : null
    const saveCheckpoint = typeof options?.onCheckpoint === 'function' ? options.onCheckpoint : null
    const section = document.createElement('section')
    section.className = 'service-bench'
    section.dataset.instrument = d.kind
    section.dataset.state = 'ready'
    section.addEventListener('click', () => {
      if (!finished) section.dataset.state = 'active'
    }, true)
    section.innerHTML =
      '<div class="bench-meta" aria-live="polite"></div><p class="minigame-instruction"></p><div class="scope"></div><div class="keys"></div><output role="status"></output>'
    el.append(section)
    const meta = section.firstChild,
      hint = section.children[1],
      scope = section.children[2],
      keys = section.children[3],
      status = section.lastChild
    const setMeta = (labels = []) => {
      meta.replaceChildren()
      for (const item of labels) {
        if (!item) continue
        const pill = document.createElement('span')
        pill.className = 'bench-pill' + (item.tone ? ' is-' + item.tone : '')
        pill.textContent = item.text
        meta.append(pill)
      }
    }
    if (checkpoint) setMeta([{ text: 'Resumed checkpoint', tone: 'resumed' }])
    else if (d.kind === 'delivery') setMeta([{ text: 'Stage 2 / 2 · Lab Delivery', tone: 'stage' }])
    const kind = d.kind
    let finished = false
    const history = []
    const send = (answer) => {
      if (finished || !section.isConnected) return
      finished = true
      section.dataset.state = 'checking'
      status.textContent = 'Checking station…'
      submit(answer)
    }
    const fault = (message) => {
      section.dataset.state = 'fault'
      status.textContent = message
      sfx('error')
    }
    function key(name, fn, group = keys) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = name
      b.onclick = () => {
        if (!finished) {
          sfx(kind)
          fn(b)
        }
      }
      group.append(b)
      return b
    }
    function range(name, max, start, draw) {
      const row = document.createElement('label')
      row.className = 'bench-range-row'
      const labelEl = document.createElement('span')
      labelEl.textContent = name
      const input = document.createElement('input')
      input.type = 'range'
      input.min = 0
      input.max = max
      input.value = start
      const value = document.createElement('b')
      value.className = 'bench-range-val'
      row.append(labelEl, input, value)
      keys.append(row)
      value.textContent = start
      input.oninput = () => {
        value.textContent = input.value
        draw()
      }
      return () => input.valueAsNumber
    }
    function trace(points, tint = 'currentColor') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 240 72')
      for (const [i, p] of points.entries()) {
        const line = document.createElementNS(svg.namespaceURI, 'polyline')
        line.setAttribute('points', p)
        line.setAttribute('stroke', i ? '#ffb986' : tint)
        line.setAttribute('stroke-width', i ? 2 : 3)
        line.setAttribute('fill', 'none')
        svg.append(line)
      }
      svg.ariaHidden = 'true'
      scope.prepend(svg)
    }
    // The plots use a fixed grid independent of CSS and device pixel ratio.
    // Text, switches and status remain accessible with the plot disabled.
    const screen = document.createElement('canvas')
    screen.width = 240
    screen.height = 64
    screen.ariaHidden = 'true'
    const ink = screen.getContext('2d')
    const dark = '#091322',
      steel = '#35546b',
      rim = '#85b1bf',
      hot = '#ff875a',
      amber = '#ffce80',
      aqua = '#77fff2'
    function tile(x, y, w, h, tint) {
      if (!ink) return
      ink.fillStyle = tint
      ink.fillRect(Math.round(x), Math.round(y), w, h)
    }
    function line(x, y, x2, y2, tint, size = 1) {
      const count = Math.ceil(Math.max(Math.abs(x2 - x), Math.abs(y2 - y), 1))
      for (let j = 0; j <= count; j++)
        tile(x + ((x2 - x) * j) / count, y + ((y2 - y) * j) / count, size, size, tint)
    }
    function block(x, y, w, h, c = steel) {
      tile(x, y, w, h, dark)
      tile(x + 1, y + 1, w - 2, h - 3, c)
      tile(x + 2, y + 2, w - 4, 1, rim)
      tile(x + 1, y + h - 3, w - 2, 1, '#193043')
      for (const i of [x + 3, x + w - 5]) tile(i, y + 4, 2, 2, dark)
    }
    function prepare() {
      if (!ink) return
      if (!screen.isConnected) scope.prepend(screen)
      ink.clearRect(0, 0, 240, 64)
      for (let x = 0; x < 240; x += 8) for (let y = 0; y < 64; y += 8) tile(x, y, 1, 1, '#26405b')
    }
    function label(x, y, text, color) {
      if (!ink) return
      ink.fillStyle = color
      ink.font = 'bold 11px monospace'
      ink.fillText(text, x, y)
    }
    if (kind === 'wires') {
      hint.textContent =
        'Connect each numbered jack to its shape. The relay swaps the first lead with the marked lead. Select a connected jack to unplug it.'
      const shapes = ['◆', '●', '▲', '■']
      const outs = [...d.pins]
      ;[outs[0], outs[d.relay]] = [outs[d.relay], outs[0]]
      let from = null
      const pair = [-1, -1, -1, -1]
      const starts = [],
        ends = []
      const diagram = () => {
        scope.textContent =
          d.pins.map((n, i) => i + 1 + ' ' + shapes[n]).join('   ') + '   /   Relay 1 ↔ ' + (d.relay + 1)
        prepare()
        for (let i = 0; i < 4; i++) {
          const y = 8 + i * 16
          for (const x of [22, 204]) {
            block(x, y - 7, 14, 15)
            tile(x + 4, y - 3, 6, 6, dark)
            tile(x + 5, y - 2, 4, 4, amber)
          }
          label(7, y + 4, i + 1, from === i ? aqua : rim)
          label(222, y + 4, shapes[i], rim)
          if (pair[i] < 0) continue
          const end = 8 + pair[i] * 16
          const path = [
            [30, y],
            [52 + i * 12, y],
            [148 + i * 12, end],
            [210, end],
          ]
          for (const [size, color] of [
            [5, dark],
            [3, [aqua, hot, amber, '#b3a5ff'][i]],
            [1, '#ffffffaa'],
          ]) {
            for (let k = 1; k < path.length; k++) {
              const [x0, y0] = path[k - 1],
                [x1, y1] = path[k]
              line(x0, y0 - (size >> 1), x1, y1 - (size >> 1), color, size)
            }
          }
        }
        starts.forEach((b, i) => {
          b.ariaPressed = String(i === from)
          b.textContent = i + 1 + (pair[i] === -1 ? ' ○' : ' ' + shapes[pair[i]])
        })
        ends.forEach((b, i) => (b.ariaPressed = String(pair.includes(i))))
      }
      const left = document.createElement('div'),
        right = document.createElement('div')
      keys.append(left, right)
      for (let i = 0; i < 4; i++) {
        starts.push(
          key(
            String(i + 1),
            () => {
              pair[i] = -1
              from = i
              diagram()
            },
            left,
          ),
        )
        ends.push(
          key(
            shapes[i],
            () => {
              if (from === null) return fault('Choose a numbered jack first.')
              if (pair.includes(i)) return fault('Output in use. Unplug its jack first.')
              pair[from] = i
              from = null
              status.textContent = 'Lead seated'
              diagram()
            },
            right,
          ),
        )
      }
      // Live SVG cable preview for pointer dragging; keeps keyboard/two-tap path identical.
      const dragSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      dragSvg.setAttribute('class', 'wire-drag-preview')
      dragSvg.setAttribute('aria-hidden', 'true')
      keys.classList.add('has-wire-preview')
      keys.append(dragSvg)
      let dragState = null
      const cancelDrag = () => {
        if (dragState?.line) dragState.line.remove()
        dragState = null
      }
      starts.forEach((start, i) => {
        start.style.touchAction = 'none'
        start.onpointerdown = (event) => {
          if (!event.isPrimary || event.button !== 0 || finished) return
          cancelDrag()
          start.setPointerCapture(event.pointerId)
          const lineEl = document.createElementNS(dragSvg.namespaceURI, 'path')
          lineEl.setAttribute('stroke', [aqua, hot, amber, '#b3a5ff'][i])
          lineEl.setAttribute('stroke-width', '3')
          lineEl.setAttribute('stroke-linecap', 'square')
          lineEl.setAttribute('fill', 'none')
          dragSvg.append(lineEl)
          dragState = { start, pointerId: event.pointerId, line: lineEl }
        }
        start.onpointermove = (event) => {
          if (!dragState || dragState.start !== start || dragState.pointerId !== event.pointerId) return
          const box = keys.getBoundingClientRect()
          if (!box.width || !box.height) return
          dragSvg.setAttribute('viewBox', `0 0 ${Math.round(box.width)} ${Math.round(box.height)}`)
          const sr = start.getBoundingClientRect()
          const x = sr.right - box.left
          const y = sr.top + sr.height / 2 - box.top
          const tx = event.clientX - box.left
          const ty = event.clientY - box.top
          const mx = (x + tx) / 2
          dragState.line.setAttribute('d', `M${Math.round(x)} ${Math.round(y)} H${Math.round(mx)} V${Math.round(ty)} H${Math.round(tx)}`)
        }
        start.onpointercancel = cancelDrag
        start.onlostpointercapture = cancelDrag
        start.onpointerup = (event) => {
          if (!start.hasPointerCapture(event.pointerId) || finished) {
            cancelDrag()
            return
          }
          const drop = document.elementFromPoint(event.clientX, event.clientY)
          cancelDrag()
          const target = ends.find((el) => el.contains(drop))
          if (!target) return
          // Suppress only the compatibility click generated by this drag.
          start.click()
          target.click()
          const suppress = (e) => {
            if (e.detail > 0) e.stopImmediatePropagation()
          }
          start.addEventListener('click', suppress, { once: true, capture: true })
          setTimeout(() => start.removeEventListener('click', suppress, true), 0)
        }
      })
      trackMinigameCleanup(cancelDrag)
      key('Test circuit', () => {
        const i = outs.findIndex((n, i) => pair[i] !== n)
        if (i !== -1) return fault('Check lead ' + (i + 1) + '. Read the relay before connecting.')
        send(pair)
      })
      diagram()
    } else if (kind === 'memory') {
      hint.textContent = 'Read both signal tapes. Follow the arrow on each playback.'
      const glyph = ['◆', '●', '▲', '■']
      const resumedTape2 = checkpoint?.stage === 'tape2'
      let tape = resumedTape2 ? 1 : 0,
        timer,
        ready = false
      if (resumedTape2) {
        history.push(...d.tapes[0])
        setMeta([{ text: 'Resumed · Tape 2 / 2', tone: 'resumed' }])
      } else {
        setMeta([{ text: 'Tape 1 / 2', tone: 'stage' }])
      }
      function replay() {
        clearTimeout(timer)
        history.length = 0
        if (tape) history.push(...d.tapes[0])
        ready = false
        setMeta([{ text: tape ? (resumedTape2 ? 'Resumed · Tape 2 / 2' : 'Tape 2 / 2') : 'Tape 1 / 2', tone: tape ? 'resumed' : 'stage' }])
        const reverse = tape && d.reverse
        scope.textContent =
          (reverse ? '← Reverse   ' : '→ Forward   ') + d.tapes[tape].map((i) => glyph[i]).join('  ')
        prepare()
        const reels = [48, 192]
        for (const x of reels) {
          block(x - 25, 5, 50, 53)
          for (let j = 0; j < 20; j++) {
            const angle = (j * Math.PI) / 10
            const dx = Math.cos(angle),
              dy = Math.sin(angle)
            line(x + dx * 18, 29 + dy * 18, x + dx * 15, 29 + dy * 15, rim, 2)
            if (j % 4 === 0) line(x, 29, x + dx * 10, 29 + dy * 10, amber, 2)
          }
          tile(x - 3, 26, 7, 7, dark)
        }
        block(78, 9, 84, 38)
        for (const [j, g] of d.tapes[tape].entries()) {
          for (let k = 0; k < 8; k++) {
            const amp = [3, 6, 10, 13][g]
            const h = Math.round(Math.abs(Math.cos(k * 0.8)) * amp)
            tile(83 + j * 19 + k * 2, 28 - h, 1, 2 * h + 1, aqua)
          }
        }
        line(47, 48, 192, 48, hot)
        line(47, 49, 192, 49, amber)
        status.textContent = 'Tape ' + (tape + 1) + ' / 2'
        timer = setTimeout(() => {
          scope.textContent = reverse ? 'Read from right to left' : 'Read from left to right'
          tile(80, 13, 80, 31, dark)
          for (let k = 0; k < d.tapes[tape].length; k++) block(86 + 18 * k, 19, 14, 19)
          scope.prepend(screen)
          ready = true
        }, 2400)
      }
      for (const [i, g] of glyph.entries())
        key(g, () => {
          if (!ready) return
          const n = history.length - (tape ? 3 : 0)
          const target = d.tapes[tape]
          if (i !== target[tape && d.reverse ? target.length - 1 - n : n]) {
            replay()
            return fault('Signal lost. Retry this tape.')
          }
          history.push(i)
          status.textContent = n + 1 + ' / ' + target.length
          if (n + 1 === target.length) {
            if (tape) send(history)
            else {
              saveCheckpoint?.({ stage: 'tape2', answer: [...d.tapes[0]] })
              tape = 1
              replay()
            }
          }
        })
      key('Replay', replay)
      replay()
      trackMinigameCleanup(() => clearTimeout(timer))
    } else if (kind === 'code') {
      const names = ['Bay', 'Seal', 'Rack']
      hint.textContent = 'Read the three tags in the stamped order. Finish with the last digit of their sum.'
      scope.textContent =
        d.tags.map((v, i) => names[i] + ' ' + v).join('   ') + '\n' + d.path.map((i) => names[i]).join(' → ')
      prepare()
      d.tags.forEach((digit, i) => {
        const x = 8 + i * 78
        block(x, 6, 66, 50, i === 0 ? '#344d62' : i === 1 ? '#573543' : '#3b5055')
        tile(x + 7, 15, 52, 21, dark)
        label(x + 12, 29, names[i] + ' ' + digit, amber)
        for (let k = 0; k < 23; k++) tile(x + 10 + k * 2, 41, 1 + ((k + digit) % 3 === 0), 8, rim)
      })
      const box = document.createElement('input')
      box.type = 'text'
      box.inputMode = 'numeric'
      box.maxLength = 4
      box.ariaLabel = 'Four digit code'
      box.oninput = () => {
        box.value = box.value.replace(/\D/g, '').slice(0, 4)
      }
      keys.append(box)
      for (let i = 0; i < 10; i++)
        key(String(i), () => {
          if (box.value.length < 4) box.value += i
          box.focus()
        })
      key('⌫', () => {
        box.value = box.value.slice(0, -1)
        box.focus()
      })
      key('Clear', () => {
        box.value = ''
        box.focus()
      })
      const test = () => {
        const digits = Array.from(box.value, Number)
        const mismatch = d.path.findIndex((n, i) => digits[i] !== d.tags[n])
        if (mismatch >= 0)
          return fault('Check digit ' + (mismatch + 1) + ' on the ' + names[d.path[mismatch]] + ' tag.')
        if (digits[3] !== d.tags.reduce((a, b) => a + b, 0) % 10)
          return fault('Add all three numbers. Keep only the units digit.')
        send(digits)
      }
      key('Unlock', test)
      box.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault()
          test()
        }
      }
    } else if (kind === 'reboot') {
      hint.textContent =
        'Test the fuses, disconnect the failed line, feed its bypass from a healthy line and start the CPU.'
      const names = ['A', 'B', 'C']
      const resumedIsolated = checkpoint?.stage === 'isolated'
      if (resumedIsolated) {
        history.push(9, d.fault)
        scope.textContent = names.map((n, i) => n + (i === d.fault ? ' × FAULT' : ' + OK')).join('   ')
        status.textContent = 'Resumed · Line isolated. Feed from another line.'
        setMeta([{ text: 'Resumed · Fault isolated', tone: 'resumed' }])
      } else {
        scope.textContent = 'A ─── B ─── C\nBUS  /  open'
      }
      function bus() {
        prepare()
        for (let i = 0; i < 3; i++) {
          const x = 19 + i * 65
          const c = history.length ? (i === d.fault ? hot : aqua) : rim
          block(x, 3, 44, 32)
          label(x + 7, 23, names[i], c)
          tile(x + 21, 10, 13, 18, dark)
          tile(x + 25, history[1] === i ? 19 : 12, 5, 7, c)
          const live = history[2] === i
          line(x + 20, 35, x + 20, history[1] === i ? 39 : 51, live ? aqua : c, 2)
          if (live) line(x + 20, 51, 220, 51, aqua, 3)
        }
        line(39, 53, 221, 53, history.length === 3 ? aqua : steel, 2)
        block(201, 6, 37, 35)
        label(210, 27, 'CPU', history.length === 3 ? aqua : rim)
        line(220, 41, 220, 51, history.length === 3 ? aqua : rim, 2)
      }
      bus()
      key('Test fuses', () => {
        scope.textContent = names.map((n, i) => n + (i === d.fault ? ' × FAULT' : ' + OK')).join('   ')
        history.splice(0, history.length, 9)
        bus()
        status.textContent = 'Isolate the failed line.'
      })
      names.forEach((n, i) =>
        key('Cut ' + n, () => {
          if (!history.length) return fault('Test fuses first.')
          if (i !== d.fault) return fault('Healthy line restored. Cut the failed branch.')
          history.splice(1, 2, i)
          bus()
          saveCheckpoint?.({ stage: 'isolated', answer: [9, d.fault] })
          setMeta([{ text: 'Checkpoint saved · Isolated', tone: 'resumed' }])
          status.textContent = 'Line isolated. Feed from another line.'
        }),
      )
      names.forEach((n, i) =>
        key('Feed ' + n, () => {
          if (history.length < 2 || d.fault === i)
            return fault('Isolate the fault first. Use a healthy feed.')
          history[2] = i
          bus()
          status.textContent = n + ' → BUS · ready'
        }),
      )
      key('Start CPU', () =>
        history.length === 3 ? send([...history, 8]) : fault('BUS needs a bypass feed.'),
      )
    } else if (kind === 'stabilize') {
      hint.textContent =
        'Trim power to the requested level and keep heat between 3 and 5 for 1.2 seconds. Extra cooling lowers power.'
      const power = range('Drive', 14, 3, () => {}),
        coolant = range('Coolant', 8, 2, () => {})
      let stable = 0,
        time = performance.now(),
        pressure = 2,
        heat = 2
      const loop = setInterval(() => {
        const now = performance.now(),
          dt = now - time
        time = now
        if (document.hidden || dt > 200) {
          stable = 0
          return
        }
        const p = power() - Math.floor(coolant() / 2),
          t = power() - coolant() * 2 + d.heat
        const mix = 1 - Math.exp(-dt / 130)
        pressure += (p - pressure) * mix
        heat += (t - heat) * mix
        const safe =
          p === d.power &&
          t >= 3 &&
          t <= 5 &&
          Math.abs(pressure - d.power) < 0.15 &&
          heat >= 2.95 &&
          heat <= 5.05
        stable = safe ? stable + dt : 0
        scope.textContent =
          'Power ' +
          pressure.toFixed(1) +
          ' / ' +
          d.power +
          '   Heat ' +
          heat.toFixed(1) +
          '\n' +
          (t > 5
            ? 'Increase coolant'
            : t < 3
              ? 'Reduce coolant'
              : p !== d.power
                ? p > d.power
                  ? 'Lower drive'
                  : 'Raise drive'
                : 'Holding ' + Math.floor(stable / 12) + '%')
        prepare()
        for (const [idx, current, goal] of [
          [0, pressure, d.power],
          [1, heat, 4],
        ]) {
          const x = 5 + idx * 121
          block(x, 3, 109, 48)
          tile(x + 6, 10, 97, 32, dark)
          const at = (v) => x + 11 + 6 * Math.max(0, Math.min(v, 14))
          label(x + 9, 21, idx ? 'HEAT' : 'POWER', rim)
          for (let j = 0; j < 15; j++) {
            const ok = idx ? Math.abs(j - goal) <= 1 : j === goal
            tile(at(j) - 1, 26, 4, 10, ok ? aqua : idx && j > 5 ? '#b74b36' : '#455a70')
          }
          tile(at(current), 23, 2, 17, 'white')
          tile(at(current) - 2, 22, 6, 3, amber)
        }
        for (let i = 0; i < 32; i++) tile(8 + i * 7, 55, 5, 4, i < stable / 37.5 ? aqua : steel)
        if (stable >= 1200) {
          clearInterval(loop)
          send([power(), coolant()])
        }
      }, 65)
      trackMinigameCleanup(() => clearInterval(loop))
    } else if (kind === 'calibrate') {
      hint.textContent =
        'Set both mirrors to pass the beam through the two targets. One notch changes the reflected ray by 30°.'
      const a = [0, 0]
      const draw = () => {
        // Reflection off a plane at angle m gives 2m minus the incident
        // angle. Beam coordinates use a downward positive y axis.
        const first = 18 + d.source * 8
        const second = 58 - first
        const path = [
          [7, 52],
          [53, first],
          [146, second],
          [227, 31],
        ]
        const slopes = path.slice(1).map(([x, y], i) => Math.atan2(y - path[i][1], x - path[i][0]))
        let bearing = slopes[0],
          lit = true
        const hits = []
        scope.textContent = ''
        prepare()
        for (const [x, y] of path) block(x - 6, y - 7, 13, 15)
        line(...path[0], ...path[1], amber, 2)
        for (let i = 0; i < 2; i++) {
          const [x, y] = path[i + 1],
            [X, Y] = path[i + 2]
          const mount = (slopes[i] + slopes[i + 1]) / 2 - (d.angles[i] * Math.PI) / 12
          const angle = mount + (a[i] * Math.PI) / 12
          bearing = 2 * angle - bearing
          const dx = Math.cos(angle) * 11,
            dy = Math.sin(angle) * 11
          line(x - dx, y - dy, x + dx, y + dy, rim, 4)
          line(x - dx, y - dy, x + dx, y + dy, 'white', 2)
          label(x - 3, y > 31 ? y - 11 : y + 21, 'AB'[i], aqua)
          const distance = Math.hypot(X - x, Y - y)
          const ex = x + distance * Math.cos(bearing),
            ey = y + distance * Math.sin(bearing)
          const hit = lit && Math.hypot(ex - X, ey - Y) < 3
          if (lit) line(x, y, ex, ey, hit ? aqua : hot, 2)
          if (hit) tile(X - 2, Y - 3, 6, 6, aqua)
          hits.push(hit ? 'hit' : lit ? 'off' : 'no beam')
          lit = hit
        }
        scope.append('A ' + a[0] * 15 + '° · ' + hits[0] + '   B ' + a[1] * 15 + '° · ' + hits[1])
      }
      for (const [i, n] of ['A', 'B'].entries())
        for (const k of [-1, 1])
          key(n + (k > 0 ? ' +' : ' −'), () => {
            history.push([...a])
            a[i] = (a[i] + k + 4) % 4
            draw()
          })
      key('Undo', () => {
        if (history.length) a.splice(0, 2, ...history.pop())
        draw()
      })
      key('Reset', () => {
        history.push([...a])
        a.fill(0)
        draw()
      })
      key('Receive', () =>
        a.some((n, i) => n !== d.angles[i])
          ? fault(a[0] !== d.angles[0] ? 'Align A before B.' : 'Aim B at the receiver.')
          : send(a),
      )
      draw()
    } else if (kind === 'scan') {
      hint.textContent =
        'Scan the tallest peak. Isolate both neighbouring bands, wrapping across the ends, then seal the specimen.'
      const resumedPeak = checkpoint?.stage === 'peak'
      if (resumedPeak) {
        history.push(d.sample)
        setMeta([{ text: 'Resumed · Peak isolated', tone: 'resumed' }])
        status.textContent = 'Resumed · Pick both neighbouring bands'
      }
      const bins = d.spectrum.map((n, i) => {
        const b = key(i + 1 + ' · ' + n, (btn) => {
          if (!history.length && i !== d.sample) return fault('Wrong peak. Scan the tallest bar.')
          if (history.length && ![1, 5].includes(Math.abs(i - d.sample)))
            return fault('Use the two nearest bands.')
          if (!history.includes(i)) {
            history.push(i)
            if (history.length === 1 && i === d.sample) {
              saveCheckpoint?.({ stage: 'peak', answer: [d.sample] })
              setMeta([{ text: 'Checkpoint saved · Peak isolated', tone: 'resumed' }])
            }
          }
          btn.ariaPressed = 'true'
          bands()
          status.textContent = ['', 'Sample found', 'One band left', 'Ready to seal'][history.length]
        })
        if (resumedPeak && i === d.sample) b.ariaPressed = 'true'
        return b
      })
      function bands() {
        prepare()
        for (const [i, n] of d.spectrum.entries()) {
          const x = 6 + i * 39
          block(x, 3, 33, 58)
          tile(x + 6, 10, 21, 34, dark)
          const chosen = history.includes(i)
          for (let j = 0; j <= n; j++) tile(x + 8, 40 - 5 * j, 17, 3, chosen ? amber : aqua)
          label(x + 12, 55, i + 1, chosen ? amber : 'white')
        }
      }
      bands()
      key('Rescan', () => {
        history.length = 0
        bins.forEach((b) => (b.ariaPressed = 'false'))
        bands()
        status.textContent = 'Ready'
      })
      key('Seal', () => (history.length === 3 ? send(history) : fault('Scan and isolate first.')))
    } else if (kind === 'encrypt') {
      hint.textContent =
        'Find the shift in the two examples. A reversed arrow means reverse the row after shifting. Swap two blocks at a time.'
      const shift = (list) => {
        const a = list.slice(d.rotate).concat(list.slice(0, d.rotate))
        return d.flip ? a.reverse() : a
      }
      scope.textContent =
        ['ABCD', 'CDBA'].map((s) => s + ' → ' + shift([...s]).join('')).join('    ') +
        '\nSeal ' +
        (d.flip ? '←' : '→')
      const glyph = 'ABCD',
        blocks = [...d.blocks]
      const goal = shift(blocks)
      let selected = null
      const buttons = blocks.map((_, i) =>
        key('', () => {
          if (selected === null) selected = i
          else {
            history.push([...blocks])
            ;[blocks[i], blocks[selected]] = [blocks[selected], blocks[i]]
            selected = null
          }
          draw()
        }),
      )
      function draw() {
        prepare()
        for (const [j, order] of [d.blocks, blocks].entries()) {
          for (let i = 0; i < 4; i++) {
            const x = 20 + i * 53,
              y = 1 + j * 34
            block(x, y, 42, 28, i === selected && j ? '#656046' : steel)
            const c = order[i]
            const tint = [aqua, hot, amber, '#b4a3fa'][c]
            tile(x + 5, y + 7, 31, 15, dark)
            label(x + 9, y + 18, glyph[c], tint)
            for (let k = 0; k < 4; k++) tile(x + 21 + k * 3, y + 10, 2, 9, k <= c ? tint : steel)
          }
        }
        buttons.forEach((b, i) => {
          b.textContent = glyph[blocks[i]]
          b.ariaPressed = String(i === selected)
        })
      }
      key('Undo', () => {
        if (history.length) blocks.splice(0, 4, ...history.pop())
        selected = null
        draw()
      })
      key(
        'Hint',
        () =>
          (status.textContent =
            'Move ' + d.rotate + ' from the left to the end.' + (d.flip ? ' Then reverse.' : '')),
      )
      key('Encode', () => {
        const i = goal.findIndex((n, i) => n !== blocks[i])
        if (i !== -1) return fault('Check block ' + (i + 1))
        send(blocks)
      })
      draw()
    } else if (kind === 'restore') {
      hint.textContent =
        'Tune the receiver to the reference wave. Match channel, frequency and phase to lock.'
      const ch = range('Channel', 2, 0, draw),
        freq = range('Frequency', 9, 1, draw),
        phase = range('Phase', 7, 0, draw)
      function wave(f, p, noise) {
        return Array.from(
          { length: 121 },
          (_, i) =>
            i * 2 +
            ',' +
            (36 + Math.sin(Math.PI * ((i * f) / 60 + p / 4)) * 23 + (noise ? Math.sin(i * 37) * 9 : 0)),
        ).join(' ')
      }
      function draw() {
        const off = ((d.phase - phase() + 12) % 8) - 4
        scope.textContent =
          'Channel ' +
          (ch() === d.channel ? 'OK' : 'noisy') +
          '   Δ frequency ' +
          (d.frequency - freq()) +
          '   Δ phase ' +
          off
        trace([wave(d.frequency, d.phase, false), wave(freq(), phase(), ch() !== d.channel)])
      }
      key('Lock', () =>
        ch() === d.channel && freq() === d.frequency && phase() === d.phase
          ? send([ch(), freq(), phase()])
          : fault('Find a clear channel and reduce both differences to zero.'),
      )
      draw()
    } else if (kind === 'cleanse') {
      hint.textContent = 'Locate the spiked source, close its valve and remove only the striped colonies.'
      scope.textContent = '✹ Source     ▧ Colony     ○ Mineral'
      const resumedSource = checkpoint?.stage === 'source_closed'
      if (resumedSource) {
        history.push(d.sites[0])
        setMeta([{ text: 'Resumed · Source closed', tone: 'resumed' }])
        status.textContent = 'Resumed · Clear remaining 3 colonies'
      }
      let pressure = false
      function valves() {
        prepare()
        for (let i = 0; i < 9; i++) {
          const x = 28 + (i % 3) * 47,
            y = 10 + Math.floor(i / 3) * 21
          const type = d.sites.indexOf(i)
          const tint = history.includes(i) ? aqua : type === 0 ? hot : type > 0 ? amber : rim
          if (i % 3 < 2) line(x, y, x + 47, y, history.length ? steel : '#824434', 3)
          if (i < 6) line(x, y, x, y + 21, history.length ? steel : '#824434', 3)
          block(x - 14, y - 9, 28, 19)
          label(x - 7, y + 5, i + 1, tint)
          for (let k = 0; k < 4; k++) tile(x + 3, y - 4 + k * 2, 5, 1, tint)
        }
        block(159, 6, 60, 54)
        tile(164, 13, 50, 37, dark)
        label(175, 26, 'LINE', rim)
        for (let i = 0; i < 6; i++) tile(169 + i * 7, 33, 5, 10, pressure ? hot : i < 2 ? aqua : steel)
      }
      valves()
      for (let i = 0; i < 9; i++) {
        const type = d.sites.indexOf(i)
        const b = key(i + 1 + ' ' + (type === 0 ? '✹' : type > 0 ? '▧' : '○'), (btn) => {
          if (pressure) return fault('Bleed the line before continuing.')
          if (type < 0) {
            pressure = true
            valves()
            return fault('Mineral deposit. Bleed pressure.')
          }
          if (!history.length && type !== 0) return fault('Close the spiked source first.')
          if (!history.includes(i)) {
            history.push(i)
            if (type === 0 && history.length === 1) {
              saveCheckpoint?.({ stage: 'source_closed', answer: [d.sites[0]] })
              setMeta([{ text: 'Checkpoint saved · Source closed', tone: 'resumed' }])
            }
          }
          btn.ariaPressed = 'true'
          valves()
          btn.textContent = '✓ ' + (i + 1)
          status.textContent = 'Closed · ' + (history.length - 1) + ' / 3 clear'
          if (history.length === 4) send(history)
        })
        if (resumedSource && i === d.sites[0]) {
          b.ariaPressed = 'true'
          b.textContent = '✓ ' + (i + 1)
        }
        b.ariaLabel = 'Site ' + (i + 1) + ' ' + (type === 0 ? 'source' : type > 0 ? 'colony' : 'mineral')
      }
      key('Bleed pressure', () => {
        pressure = false
        valves()
        status.textContent = 'Line safe'
      })
    } else {
      hint.textContent = 'Close the clamps in the marked order before releasing the seal.'
      scope.textContent = d.first ? 'R → L' : 'L → R'
      function capsule() {
        prepare()
        block(35, 12, 170, 41)
        block(54, 5, 132, 55)
        tile(64, 14, 112, 36, dark)
        tile(71, 17, 98, 29, '#19435b')
        for (let j = 0; j < 52; j++) tile(91 + j, 31 + Math.sin(j * 0.22) * 8, 3, 4, hot)
        for (let j = 0; j < 3; j++) tile(74 + 5 * j, 19, 3, 12, rim)
        for (let i = 0; i < 2; i++) {
          const locked = history.includes(i)
          const x = i === 0 ? (locked ? 47 : 23) : locked ? 173 : 197
          block(x, 4, 20, 58, locked ? '#186958' : '#7d4336')
          for (let j = 0; j < 5; j++) tile(x + 4, 11 + j * 9, 12, 5, locked ? aqua : amber)
        }
      }
      capsule()
      for (const [i, n] of ['Left', 'Right'].entries())
        key(n, (b) => {
          if (i !== (d.first + history.length) % 2) return fault('Check clamp order.')
          history.push(i)
          b.disabled = true
          capsule()
          status.textContent = n + ' secured'
        })
      key('Release seal', () => (history.length === 2 ? send(history) : fault('Close both clamps.')))
    }
  }
  root.ServiceBench = { mount, order }
})(globalThis)
