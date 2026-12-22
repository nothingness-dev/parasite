import { element } from '../game'

export function watchDeck() {
  const view = element('room-interior')
  const game = element('screen-game')
  let pending: ReturnType<typeof import('./deck').makeDeck> | undefined
  let previous: HTMLCanvasElement | null = null
  let previousAlarm = ''
  let previousContam = ''
  let disabled = false
  async function update() {
    const terrain = view.querySelector<HTMLCanvasElement>('canvas.habitat:not(.gpu-floor)')
    const alarm = game.dataset.emergency ?? ''
    const contamination = game.dataset.contamination ?? ''
    if (view.hidden) {
      previous = null
      return
    }
    if (!terrain || disabled) return
    if (document.documentElement.dataset.quality === 'Low') {
      terrain.hidden = false
      view.querySelector('.gpu-floor')?.remove()
      previous = null
      return
    }
    if (previous === terrain && alarm === previousAlarm && contamination === previousContam) return
    previous = terrain
    previousAlarm = alarm
    previousContam = contamination
    try {
      if (!pending) {
        const probe = document.createElement('canvas').getContext('webgl2')
        if (!probe) {
          view.classList.add('software-floor')
          disabled = true
          return
        }
        probe.getExtension('WEBGL_lose_context')?.loseContext()
        pending = import('./deck').then((m) => m.makeDeck())
      }
      const render = await pending
      if (
        !view.hidden &&
        terrain.isConnected &&
        terrain === previous &&
        alarm === previousAlarm &&
        contamination === previousContam
      ) {
        render(terrain, alarm, contamination === 'on')
      }
    } catch {
      view.classList.add('software-floor')
      disabled = true
      view.querySelector('.gpu-floor')?.remove()
      terrain.hidden = false
    }
  }
  const observer = new MutationObserver(update)
  observer.observe(game, { attributes: true, attributeFilter: ['data-emergency', 'data-contamination'] })
  observer.observe(view, { attributes: true, attributeFilter: ['hidden'] })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-quality'] })
  window.addEventListener('station-rendered', update)
  update()
}
