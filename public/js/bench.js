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
  function mount(el, d, submit) {
    const section = document.createElement('section')
    section.className = 'service-bench'
    section.innerHTML =
      '<p class="minigame-instruction"></p><div class="scope"></div><div class="keys"></div><output role="status"></output>'
    el.append(section)
    const hint = section.firstChild,
      scope = section.children[1],
      keys = section.children[2],
      status = section.lastChild
    const kind = d.kind
    let finished = false
    const history = []
    const send = (answer) => {
      if (finished || !section.isConnected) return
      finished = true
      status.textContent = 'Checking station…'
      submit(answer)
    }
    const fault = (message) => {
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
      const input = document.createElement('input')
      input.type = 'range'
      input.min = 0
      input.max = max
      input.value = start
      const value = document.createElement('b')
      row.append(name, input, value)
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
        trace(
          pair.flatMap((n, i) =>
            n === -1
              ? []
              : [
                  '8,' +
                    (9 + i * 18) +
                    ' 70,' +
                    (9 + i * 18) +
                    ' 170,' +
                    (9 + n * 18) +
                    ' 232,' +
                    (9 + n * 18),
                ],
          ),
        )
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
      key('Test circuit', () => {
        const i = outs.findIndex((n, i) => pair[i] !== n)
        if (i !== -1) return fault('Check lead ' + (i + 1) + '. Read the relay before connecting.')
        send(pair)
      })
      diagram()
    } else if (kind === 'memory') {
      hint.textContent = 'Read both signal tapes. Follow the arrow on each playback.'
      const glyph = ['◆', '●', '▲', '■']
      let tape = 0,
        timer,
        ready = false
      function replay() {
        clearTimeout(timer)
        history.length = tape ? 3 : 0
        ready = false
        const reverse = tape && d.reverse
        scope.textContent =
          (reverse ? '← Reverse   ' : '→ Forward   ') + d.tapes[tape].map((i) => glyph[i]).join('  ')
        status.textContent = 'Tape ' + (tape + 1) + ' / 2'
        timer = setTimeout(() => {
          scope.textContent = reverse ? 'Read from right to left' : 'Read from left to right'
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
      hint.textContent =
        'Read the three tags in the stamped order. Finish with the last digit of their sum.'
      scope.textContent =
        d.tags.map((v, i) => names[i] + ' ' + v).join('   ') +
        '\n' +
        d.path.map((i) => names[i]).join(' → ')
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
      scope.textContent = 'A ─── B ─── C\nBUS  /  open'
      key('Test fuses', () => {
        scope.textContent = names.map((n, i) => n + (i === d.fault ? ' × FAULT' : ' + OK')).join('   ')
        history.splice(0, history.length, 9)
        status.textContent = 'Isolate the failed line.'
      })
      names.forEach((n, i) =>
        key('Cut ' + n, () => {
          if (!history.length) return fault('Test fuses first.')
          if (i !== d.fault) return fault('Healthy line restored. Cut the failed branch.')
          history.splice(1, 2, i)
          status.textContent = 'Line isolated. Feed from another line.'
        }),
      )
      names.forEach((n, i) =>
        key('Feed ' + n, () => {
          if (history.length < 2 || d.fault === i)
            return fault('Isolate the fault first. Use a healthy feed.')
          history[2] = i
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
        const delta = a.map((n, i) => n - d.angles[i])
        const y = 36 + Math.sin((delta[0] * Math.PI) / 6) * 32
        const z = y + Math.sin((delta[1] * Math.PI) / 6) * 32
        scope.textContent =
          'A ' +
          a[0] * 15 +
          '° · ' +
          (delta[0] ? 'off' : 'hit') +
          '   B ' +
          a[1] * 15 +
          '° · ' +
          (delta[0] || delta[1] ? 'off' : 'hit')
        trace([
          '0,36 42,36 130,' + y + (delta[0] ? '' : ' 232,' + z),
          '125,31 135,31 135,41 125,41 125,31  230,31 238,31 238,41 230,41 230,31',
        ])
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
      key('Receive', () => (a.some((n, i) => n !== d.angles[i]) ? fault('Align A before B.') : send(a)))
      draw()
    } else if (kind === 'scan') {
      hint.textContent =
        'Scan the tallest peak. Isolate both neighbouring bands, wrapping across the ends, then seal the specimen.'
      const bins = d.spectrum.map((n, i) =>
        key(i + 1 + ' · ' + n, (b) => {
          if (!history.length && i !== d.sample) return fault('Wrong peak. Scan the tallest bar.')
          if (history.length && ![1, 5].includes(Math.abs(i - d.sample)))
            return fault('Use the two nearest bands.')
          if (!history.includes(i)) history.push(i)
          b.ariaPressed = 'true'
          status.textContent = ['', 'Sample found', 'One band left', 'Ready to seal'][history.length]
        }),
      )
      trace(d.spectrum.map((n, i) => 20 + i * 40 + ',69 ' + (20 + i * 40) + ',' + (64 - n * 9)))
      key('Rescan', () => {
        history.length = 0
        bins.forEach((b) => (b.ariaPressed = 'false'))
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
      hint.textContent =
        'Locate the spiked source, close its valve and remove only the striped colonies.'
      scope.textContent = '✹ Source     ▧ Colony     ○ Mineral'
      let pressure = false
      for (let i = 0; i < 9; i++) {
        const type = d.sites.indexOf(i)
        const b = key(i + 1 + ' ' + (type === 0 ? '✹' : type > 0 ? '▧' : '○'), (b) => {
          if (pressure) return fault('Bleed the line before continuing.')
          if (type < 0) {
            pressure = true
            return fault('Mineral deposit. Bleed pressure.')
          }
          if (!history.length && type !== 0) return fault('Close the spiked source first.')
          if (!history.includes(i)) history.push(i)
          b.ariaPressed = 'true'
          b.textContent = '✓ ' + (i + 1)
          status.textContent = 'Closed · ' + (history.length - 1) + ' / 3 clear'
          if (history.length === 4) send(history)
        })
        b.ariaLabel = 'Site ' + (i + 1) + ' ' + (type === 0 ? 'source' : type > 0 ? 'colony' : 'mineral')
      }
      key('Bleed pressure', () => {
        pressure = false
        status.textContent = 'Line safe'
      })
    } else {
      hint.textContent = 'Close the clamps in the marked order before releasing the seal.'
      scope.textContent = d.first ? 'R → L' : 'L → R'
      for (const [i, n] of ['Left', 'Right'].entries())
        key(n, (b) => {
          if (i !== (d.first + history.length) % 2) return fault('Check clamp order.')
          history.push(i)
          b.disabled = true
          status.textContent = n + ' secured'
        })
      key('Release seal', () => (history.length === 2 ? send(history) : fault('Close both clamps.')))
    }
  }
  root.ServiceBench = { mount, order }
})(globalThis)
