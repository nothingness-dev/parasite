export function rail(time: HTMLElement, cells: HTMLElement) {
  let timer: number | undefined
  function stop() {
    window.clearTimeout(timer)
    timer = undefined
  }
  function run(value: number, duration: number, monotonic = false) {
    stop()
    const total = Math.max(1, Number(duration) || 1)
    const targetPerf = monotonic ? performance.now() + Math.max(0, Number(value) || 0) : 0
    const update = () => {
      const left = monotonic
        ? Math.max(0, targetPerf - performance.now())
        : Math.max(0, value - Date.now())
      const label = left ? `Deck opens in ${Math.ceil(left / 1000)}s` : 'Waiting for station…'
      if (time.textContent !== label) time.textContent = label
      cells.style.width = `${(Math.ceil(24 * Math.min(1, left / total)) * 100) / 24}%`
      if (left) timer = window.setTimeout(update, Math.min(100, left))
    }
    update()
  }
  return { run, stop }
}
