// Keep decorative feedback independent from the pre-bundle connection controller.
export function installAirlock() {
  const bay = document.getElementById('reconnecting-overlay')!
  const audio = () => (window as Window & {
    ParasiteAudio?: { sfx?: Record<string, () => void> }
  }).ParasiteAudio?.sfx

  function sync() {
    if (bay.hidden || document.hidden || bay.dataset.compact === 'true') return
    if (!navigator.userActivation?.hasBeenActive) return
    const mode = bay.dataset.stage
    if (mode === 'create' || mode === 'join') audio()?.toggle?.()
    if (mode === 'round') audio()?.moveStart?.()
  }

  new MutationObserver(sync).observe(bay, {
    attributes: true,
    attributeFilter: ['hidden', 'data-stage'],
  })
  bay.addEventListener('animationstart', event => {
    if (event.animationName === 'bay-scan' && !document.hidden && navigator.userActivation?.hasBeenActive)
      audio()?.patch?.()
  })
}
