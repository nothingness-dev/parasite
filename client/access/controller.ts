import { element } from '../game'

type Stick = { x: number; y: number }
declare global {
  function toggleCommandMenu(): void
  interface Window {
    Pilot?: { controller?: (value: Stick | null) => void }
  }
}

// Only poll while a standard pad is present. Ignore held buttons on acquisition.
export function installController() {
  if (!navigator.getGamepads) return
  const hint = document.createElement('p')
  hint.textContent = 'Controller · Left stick to walk · D-pad to focus · A to use · B to cancel · Y for actions'
  element('flight-help').querySelector('p')?.after(hint)
  let frame = 0, index = -1, moving = false
  let previous: boolean[] = []
  function release() {
    if (moving) window.Pilot?.controller?.(null)
    moving = false
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    index = -1
    release()
  }
  function poll() {
    frame = 0
    if (document.hidden || !document.hasFocus()) return stop()
    const pad = Array.from(navigator.getGamepads()).find(p => p?.connected && p.mapping === 'standard')
    if (!pad) return stop()
    frame = requestAnimationFrame(poll)
    const buttons = pad.buttons.map(b => b.pressed)
    if (index !== pad.index) {
      release()
      index = pad.index
      previous = buttons
    }
    const hit = (n: number) => buttons[n] && !previous[n]
    const dialog = document.querySelector<HTMLElement>('dialog:modal')
    const scope = dialog || document.querySelector<HTMLElement>('#evidence-overlay.is-open,#side-panel.open') ||
      document.querySelector<HTMLElement>('.screen.active')
    const active = document.activeElement as HTMLElement | null
    const walking = scope?.id === 'screen-game' && !element('room-interior').hidden &&
      !active?.matches('input,textarea,select,[contenteditable]')
    const [x,y] = pad.axes
    if (walking && Math.hypot(x,y) > 0.24) {
      window.Pilot?.controller?.({x,y})
      moving = true
    } else release()
    const direction = hit(12)||hit(14) ? -1 : hit(13)||hit(15) ? 1 : 0
    if (direction && scope) {
      const list = Array.from(scope.querySelectorAll<HTMLElement>(
        'button,input,textarea,select,summary,a[href],[tabindex="0"]'
      )).filter(el => !el.matches(':disabled') && !el.closest('[inert]') && el.checkVisibility({visibilityProperty:true}))
      const current = active ? list.indexOf(active) : -1
      list[current < 0 ? (direction > 0 ? 0 : list.length-1) : (current+direction+list.length)%list.length]?.focus()
    } else if (hit(1)) {
      if (dialog instanceof HTMLDialogElement) dialog.requestClose()
      else document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}))
    } else if (hit(0)) {
      if (active && scope?.contains(active) && active.matches('button,input,select,textarea,summary,a[href]')) active.click()
      else if (walking) document.querySelector<HTMLButtonElement>('.field-use:not([hidden])')?.click()
    } else if (hit(3) && walking) toggleCommandMenu()
    previous = buttons
  }
  function start() {
    if (!frame) frame = requestAnimationFrame(poll)
  }
  window.addEventListener('gamepadconnected',start)
  window.addEventListener('gamepaddisconnected',()=>{stop();start()})
  window.addEventListener('blur',stop)
  window.addEventListener('focus',start)
  document.addEventListener('visibilitychange',()=>document.hidden?stop():start())
  start()
}
