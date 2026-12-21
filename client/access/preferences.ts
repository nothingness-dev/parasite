import { button, element } from '../game'

const options = {
  privacy: ['Lobby & briefing privacy', ['normal','Standard'], ['sealed','Mask lobby names and code · start role hidden']],
  sensitivity: ['Touch dead zone', ['8','Standard'], ['4','Light'], ['16','Firm']],
  brightness: ['Interface brightness', ['normal','Standard'], ['dim','Dim'], ['bright','Bright']],
  letters: ['Letter shortcuts', ['on', 'Enabled'], ['off', 'Arrows and controls only']],
  mapKey: ['Map key', ['Tab', 'Tab on world'], ['KeyB', 'B'], ['KeyN', 'N'], ['none', 'Button only']],
  hold: ['Hold actions', ['hold', 'Hold'], ['toggle', 'Press to start / stop']],
  panels: ['Panel position', ['default', 'Standard'], ['mirror', 'Swap sides']],
  reading: ['Mobile panels', ['sheet', 'Sheet'], ['full', 'Full height']],
  captions: ['Sound captions', ['off', 'Off'], ['on', 'Local cues']],
  flash: ['Animation', ['normal', 'Normal'], ['still', 'Stop effects']],
} as const

export function installAccess() {
  const help = element<HTMLDialogElement>('flight-help')
  const root = document.documentElement.dataset
  const group = document.createElement('fieldset')
  group.innerHTML = '<legend>Accessibility</legend>'
  const items: Array<() => void> = []
  for (const [key, [title, ...choices]] of Object.entries(options)) {
    const label = document.createElement('label')
    label.textContent = title
    const input = document.createElement('select')
    input.id = 'access-' + key
    for (const [value, name] of choices) input.add(new Option(name, value))
    const storage = 'parasite.controls.' + key
    try {
      const saved = localStorage.getItem(storage)
      if (saved && choices.some(([v]) => v === saved)) input.value = saved
    } catch {
      /* Private browsing can block storage. */
    }
    const apply = () => {
      root[key] = input.value
      const code = root.mapKey ?? 'Tab'
      const name =
        code === 'none' || (root.letters === 'off' && code !== 'Tab') ? 'Tap' : code.replace('Key', '')
      const map = document.querySelector<HTMLElement>('.map-key')!
      map.querySelector('kbd')!.textContent = name
      map.title = 'Station map (' + name + ')'
      const mapBadge =
        help.querySelector<HTMLElement>('kbd[data-binding="mapKey"]') ??
        help.querySelectorAll<HTMLElement>('kbd')[2]
      if (mapBadge) mapBadge.textContent = name
    }
    input.onchange = () => {
      apply()
      try {
        localStorage.setItem(storage, input.value)
      } catch {
        /* Use for this tab. */
      }
    }
    items.push(() => {
      input.selectedIndex = 0
      input.dispatchEvent(new Event('change'))
    })
    apply()
    label.append(input)
    group.append(label)
  }
  group.append(button('Reset accessibility', () => items.forEach((reset) => reset())))
  help.querySelector('form')!.lastElementChild!.before(group)
  const note = document.createElement('p')
  note.textContent = 'Online play continues while these controls are open.'
  group.after(note)
}
