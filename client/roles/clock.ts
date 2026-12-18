export function rail(time: HTMLElement, cells: HTMLElement) {
  let timer: number | undefined
  function stop() {
    window.clearTimeout(timer)
    timer = undefined
  }
  function run(deadline: number, duration: number) {
    stop()
    const update = () => {
      const left = Math.max(0, deadline - Date.now())
      const label = left ? `Deck opens in ${Math.ceil(left / 1000)}s` : 'Waiting for station…'
      if (time.textContent !== label) time.textContent = label
      cells.style.width = `${(Math.ceil(24 * Math.min(1, left / Math.max(1, duration))) * 100) / 24}%`
      if (left) timer = window.setTimeout(update, Math.min(100, left))
    }
    update()
  }
  return { run, stop }
}
