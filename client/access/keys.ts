import { button, element } from '../game'

const commands = {
  W: 'Walk up',
  A: 'Walk left',
  S: 'Walk down',
  D: 'Walk right',
  V: 'Cycle actions',
  T: 'Missions',
  P: 'Crew',
  Q: 'Evidence',
  C: 'Chat',
  R: 'Report',
  F: 'Ability',
  H: 'Actions',
  M: 'Mute',
}
const defaults = Object.keys(commands)
// The map and interaction have dedicated pickers. Keep their options reserved.
const available = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').filter((k) => !'EGXZBN'.includes(k))
const storage = 'parasite.controls.bindings'
declare global {
  interface Window {
    flightCode?: (code: string) => string
    flightKey?: (key: string) => string
  }
}

export function installKeys() {
  let keys: Record<string, string> = Object.fromEntries(defaults.map((k) => [k, k]))
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (
      saved &&
      defaults.every((k) => available.includes(saved[k])) &&
      new Set(defaults.map((k) => saved[k])).size === defaults.length
    ) {
      keys = Object.fromEntries(defaults.map((k) => [k, saved[k]]))
    }
  } catch {
    /* Keep the built-in layout. */
  }
  window.flightKey = (k) => keys[k] ?? k
  window.flightCode = (code) => {
    if (!code.startsWith('Key') || !available.includes(code.slice(3))) return code
    const action = defaults.find((k) => keys[k] === code.slice(3))
    return action ? 'Key' + action : 'Unbound'
  }
  const help = element('flight-help')
  const details = document.createElement('details')
  details.innerHTML = '<summary>Customize keyboard</summary>'
  const labels = [...help.querySelectorAll('kbd')].map((node) => ({
    node,
    key: node.textContent ?? '',
  }))
  const feedback = document.createElement('p')
  feedback.setAttribute('role', 'status')
  const selects = new Map<string, HTMLSelectElement>()
  const redraw = () => {
    for (const [k, input] of selects) input.value = keys[k]
    for (const { node, key } of labels) if (keys[key]) node.textContent = keys[key]
    const walk = ['W', 'A', 'S', 'D'].map((k) => keys[k]).join('')
    const use = element<HTMLSelectElement>('use-key').value
    const lettersOff = document.documentElement.dataset.letters === 'off'
    help.querySelector('p')!.textContent =
      'Walk with ' +
      walk +
      ', arrow keys or the touch stick. Press ' +
      use +
      ' when in reach of a station or doorway.'
    element('btn-actions').title = lettersOff ? 'Actions' : 'Actions (' + keys.H + ')'
    element('btn-actions').setAttribute('aria-label', lettersOff ? 'Actions' : 'Actions (' + keys.H + ')')
    element('btn-evidence').title = lettersOff ? 'Evidence' : 'Evidence (' + keys.Q + ')'
    document.querySelector('.flight-tip')!.textContent = lettersOff
      ? 'Arrows · Walk   Space · Use'
      : walk + ' · Walk   ' + use + ' · Use   ' + keys.H + ' · Actions'
  }
  function save() {
    redraw()
    try {
      localStorage.setItem(storage, JSON.stringify(keys))
    } catch {
      feedback.textContent = 'Changes apply to this tab only.'
    }
  }
  for (const [k, title] of Object.entries(commands)) {
    const label = document.createElement('label')
    label.textContent = title
    const input = document.createElement('select')
    selects.set(k, input)
    for (const key of available) input.add(new Option(key, key))
    input.onchange = () => {
      const owner = defaults.find((v) => keys[v] === input.value)
      if (owner) {
        feedback.textContent =
          input.value +
          ' is already assigned to ' +
          commands[owner as keyof typeof commands] +
          '. Pick an unused key first.'
        input.value = keys[k]
        return
      }
      keys[k] = input.value
      feedback.textContent = title + ' assigned to ' + input.value
      save()
    }
    label.append(input)
    details.append(label)
  }
  details.prepend(feedback)
  details.append(
    button('Reset keyboard', () => {
      for (const k of defaults) keys[k] = k
      feedback.textContent = 'Default keys restored.'
      save()
    }),
  )
  const use = element('use-key')
  use.addEventListener('change', redraw)
  help.addEventListener('change', (e) => {
    if ((e.target as HTMLElement | null)?.id === 'access-letters') redraw()
  })
  help.querySelector('fieldset')!.before(details)
  redraw()
}
