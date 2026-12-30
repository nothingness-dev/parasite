import { button, element } from '../game'
import { routes } from './routes'

function bearing(a: DOMRect, b: DOMRect) {
  const dx = b.x + b.width / 2 - a.x - a.width / 2,
    dy = b.y + b.height / 2 - a.y - a.height / 2
  if (Math.hypot(dx, dy) < 20) return 'here'
  return ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'][
    (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) + 8) % 8
  ]
}

declare global {
  interface Window {
    nextGate?: (destination: string) => string | undefined
  }
}
export function installAtlas() {
  window.nextGate = (destination) =>
    G.map
      ? routes(G.map, G.currentRoom, G.doors, RoomPaths.passage, G.activeSabotage?.type).get(destination)
          ?.steps[0]
      : undefined
  const dialog = document.createElement('dialog')
  dialog.id = 'deck-atlas'
  dialog.setAttribute('aria-labelledby', 'atlas-title')
  dialog.addEventListener('keydown', (e) => e.stopPropagation())
  document.body.append(dialog)
  const view = element('room-interior')
  const map = element('station-map')
  const heading = document.createElement('h2')
  heading.id = 'atlas-title'
  const finish = button('Return', () => dialog.close())
  function show() {
    const station = G.map
    if (!station || G.phase !== 'gameplay') return
    const origin = G.currentRoom
    heading.textContent = origin + ' / Navigation'
    dialog.replaceChildren(heading, finish)
    const self = view.querySelector('.is-self')
    if (!view.hidden && self) {
      const title = document.createElement('h3')
      title.textContent = 'On this deck'
      dialog.append(title)
      for (const obj of view.querySelectorAll<HTMLButtonElement>('.interior-object')) {
        if (obj.hidden || obj.dataset.action === 'exit') continue
        const direction = bearing(self.getBoundingClientRect(), obj.getBoundingClientRect())
        const action = button(obj.getAttribute('aria-label') + ' · ' + direction, () => {
          dialog.close()
          if (obj.isConnected && G.currentRoom === origin && G.phase === 'gameplay') obj.click()
        })
        action.disabled = obj.disabled
        dialog.append(action)
      }
    } else if (view.hidden && G.isAlive)
      dialog.append(
        button('Enter ' + origin, () => {
          dialog.close()
          RoomExplorer.open()
        }),
      )
    const caption = document.createElement('p')
    const alarm = G.activeSabotage?.type
    caption.textContent =
      'Choose a destination to take the first gate. Times exclude walking and stops.' +
      (station.id === 'outpost_ring'
        ? ' Security ↔ Communications bridge ' +
          (alarm === 'lights' ? 'offline until power returns.' : 'online · 5.2s.')
        : '')
    dialog.append(caption)
    const paths = routes(station, origin, G.doors, RoomPaths.passage, alarm)
    for (const dest of Object.keys(station.adjacency)) {
      if (dest === origin) continue
      const path = paths.get(dest)
      const reason = G.doors[origin]
        ? 'Origin sealed'
        : G.doors[dest]
          ? 'Destination sealed'
          : 'No open route'
      const label = path
        ? `${dest} · ${path.steps.length} gates · ${path.ms / 1000}s · via ${path.steps[0]}`
        : dest + ' · ' + reason
      const go = button(label, () => {
        dialog.close()
        if (path && G.phase === 'gameplay' && G.currentRoom === origin) moveToRoom(path.steps[0])
      })
      go.disabled = !path || G.isMoving || !G.isAlive
      dialog.append(go)
    }
    dialog.showModal()
  }
  const entry = button('Deck & routes', show)
  entry.className = 'action-btn'
  ;(document.getElementById('pause-utils') ?? element('mission-command-menu')).append(entry)
  const tools = document.createElement('div')
  tools.className = 'nav-tools'
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', 'Tactical map controls')
  let scale = 1,
    x = 0,
    y = 0
  const viewKey = () => ['parasite.atlas', G.roomId, G.playerId, G.map?.id].join('/')
  function restore() {
    try {
      const data = JSON.parse(sessionStorage.getItem(viewKey()) ?? 'null')
      if (
        Array.isArray(data) &&
        data.length === 3 &&
        data.every(Number.isFinite) &&
        data[0] >= 1 &&
        data[0] <= 3
      ) {
        ;[scale, x, y] = data
        apply()
      }
    } catch {
      /* Storage is optional. */
    }
  }
  function apply() {
    const limit = (v: number, size: number) =>
      Math.sign(v) * Math.min(Math.abs(v), (size * (scale - 1)) / 2)
    if (!map.offsetWidth) return
    map.style.setProperty('--legend-scale', String(Math.max(0.5, 1 / scale)))
    x = limit(x, map.offsetWidth)
    y = limit(y, map.offsetHeight)
    map.style.transform = scale === 1 ? '' : `translate(${x}px,${y}px) scale(${scale})`
    try {
      sessionStorage.setItem(viewKey(), JSON.stringify([scale, x, y]))
    } catch {
      /* In-memory only. */
    }
    tools.classList.toggle('zoomed', scale > 1)
    viewport.classList.toggle('is-pannable', scale > 1)
  }
  function reset() {
    scale = 1
    x = y = 0
    apply()
  }
  const routesBtn = button('Routes', show)
  routesBtn.title = 'Open routes'
  routesBtn.setAttribute('aria-label', 'Open routes')
  routesBtn.dataset.atlasRoutes = 'true'
  tools.append(routesBtn)
  const frame = document.createElement('div')
  frame.className = 'atlas-frame'
  map.before(frame)
  const viewport = document.createElement('div')
  viewport.className = 'atlas-window'
  viewport.append(map)
  frame.append(viewport, tools)
  viewport.style.touchAction = 'none'
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return
      e.preventDefault()
      const bounds = viewport.getBoundingClientRect()
      const next = Math.max(1, Math.min(3, scale * Math.exp(-Math.sign(e.deltaY) * 0.14)))
      x += (e.clientX - bounds.left - bounds.width / 2 - x) * (1 - next / scale)
      y += (e.clientY - bounds.top - bounds.height / 2 - y) * (1 - next / scale)
      scale = next
      apply()
    },
    { passive: false },
  )
  viewport.addEventListener('dblclick', (e) => {
    if ((e.target as HTMLElement | null)?.closest('.room-cell, .nav-tools')) return
    reset()
  })
  const activeTouches = new Map<number, { x: number; y: number }>()
  let pinch: { dist: number; scale: number; mx: number; my: number; x: number; y: number } | undefined
  let drag: { id: number; px: number; py: number; x: number; y: number } | undefined
  let moved = false
  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (activeTouches.size === 2) {
        const [a, b] = Array.from(activeTouches.values())
        pinch = {
          dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
          scale,
          mx: (a.x + b.x) / 2,
          my: (a.y + b.y) / 2,
          x,
          y,
        }
        drag = undefined
        return
      }
    }
    if (!e.isPrimary || e.button !== 0) return
    moved = false
    if (scale > 1) {
      const sel = window.getSelection?.()
      if (sel && !sel.isCollapsed) sel.removeAllRanges()
      e.preventDefault()
      drag = { id: e.pointerId, px: e.clientX, py: e.clientY, x, y }
    }
  })
  viewport.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pinch && activeTouches.size === 2) {
        const [a, b] = Array.from(activeTouches.values())
        const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const bounds = viewport.getBoundingClientRect()
        const next = Math.max(1, Math.min(3, pinch.scale * (dist / pinch.dist)))
        x = pinch.x + (pinch.mx - bounds.left - bounds.width / 2 - pinch.x) * (1 - next / pinch.scale)
        y = pinch.y + (pinch.my - bounds.top - bounds.height / 2 - pinch.y) * (1 - next / pinch.scale)
        scale = next
        moved = true
        apply()
        return
      }
    }
    if (drag?.id !== e.pointerId || (e.pointerType === 'mouse' && !e.buttons)) return
    const dx = e.clientX - drag.px
    const dy = e.clientY - drag.py
    if (!moved && Math.hypot(dx, dy) < 6) return
    if (!moved) {
      viewport.setPointerCapture(e.pointerId)
      viewport.classList.add('is-dragging')
    }
    moved = true
    x = drag.x + dx
    y = drag.y + dy
    apply()
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    viewport.addEventListener(name, (e) => {
      activeTouches.delete(e.pointerId)
      if (activeTouches.size < 2) pinch = undefined
      if (drag?.id === e.pointerId) {
        drag = undefined
        viewport.classList.remove('is-dragging')
      }
    })
  }
  viewport.addEventListener(
    'click',
    (e) => {
      if (moved && e.detail) {
        e.preventDefault()
        e.stopImmediatePropagation()
        moved = false
      }
    },
    true,
  )
  new ResizeObserver(apply).observe(map)
  socket.on('reconnect_success', restore)
  restore()
  socket.on('phase_changed', () => {
    dialog.close()
    if (G.phase === 'lobby' || G.phase === 'role_reveal') reset()
  })
  socket.on('disconnect', () => dialog.close())
  socket.on('game_over', () => {
    dialog.close()
    reset()
  })
}
