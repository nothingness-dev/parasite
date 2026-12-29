import { buildChamber, buildReceiver } from './chamber'
import { button, element } from './game'

declare global {
  function toggleAudioSettingsPanel(force: boolean): void
  function setVolumeFromUI(value: number): void
  function syncReducedAudioUI(): void
  function syncMuteIcons(): void
  function sfx(name: string): void
  interface Window {
    ParasiteAudio: {
      getVolume(): number
      setMuted(value: boolean): void
      isMuted(): boolean
      setReducedAudio(value: boolean | null): void
      isReducedAudio(): boolean
      reducedAudioIsExplicit(): boolean
      setChannelVolume?(channel: string, value: number): void
      getChannelVolume?(channel: string): number
      getChannels?(): Record<string, number>
    }
  }
}

function settings() {
  const host = document.createElement('dialog')
  host.id = 'console-settings'
  host.setAttribute('aria-labelledby', 'console-title')
  document.body.append(host)
  const panel = element('audio-settings-panel')
  const head = document.createElement('header')
  head.innerHTML = '<h2 id="console-title">Station settings</h2><span>Live preview</span>'
  const nav = document.createElement('nav')
  nav.ariaLabel = 'Settings categories'
  const foot = document.createElement('footer')
  const sections = new Map<string, HTMLElement>()
  const controls = Array.from(
    panel.querySelectorAll<HTMLElement>(':scope > :not(.orbit-controls), .orbit-controls > label'),
  )
  const values = new Map<HTMLInputElement | HTMLSelectElement, string | boolean>()
  const toggles = new Map<HTMLButtonElement, boolean>()
  const audio = window.ParasiteAudio
  let muted = false,
    reduced: boolean | null = null,
    volume = 0.6,
    savedChannels: Record<string, number> = { footsteps: 0.8, equipment: 0.85, ambient: 0.35, danger: 0.75 }
  const channelInputs: Array<{ key: string; input: HTMLInputElement; output: HTMLOutputElement }> = []
  const channelDefaults: Record<string, number> = { footsteps: 0.8, equipment: 0.85, ambient: 0.35, danger: 0.75 }
  const track = element('volume-track')
  function syncChannelInputs() {
    const live = audio.getChannels?.() || channelDefaults
    for (const item of channelInputs) {
      const pct = Math.round((live[item.key] ?? channelDefaults[item.key]) * 100)
      item.input.value = String(pct)
      item.output.textContent = pct + '%'
      item.input.setAttribute('aria-valuetext', `${pct}%`)
      item.input.style.setProperty('--level', pct + '%')
    }
  }
  function cache() {
    values.clear()
    toggles.clear()
    muted = audio.isMuted()
    volume = audio.getVolume()
    reduced = audio.reducedAudioIsExplicit() ? audio.isReducedAudio() : null
    savedChannels = audio.getChannels?.() || { ...channelDefaults }
    syncChannelInputs()
    for (const input of panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select,input'))
      values.set(
        input,
        input instanceof HTMLInputElement && input.type === 'checkbox' ? input.checked : input.value,
      )
    for (const input of panel.querySelectorAll<HTMLButtonElement>('[data-preference]'))
      toggles.set(input, input.ariaPressed === 'true')
  }
  function restore(defaults = false) {
    for (const [input, value] of toggles)
      if ((input.ariaPressed === 'true') !== (defaults ? false : value)) input.click()
    for (const [input, value] of values) {
      if (input instanceof HTMLSelectElement) {
        if (defaults) input.selectedIndex = 0
        else input.value = String(value)
        input.dispatchEvent(new Event('change'))
      } else {
        const opt = input.dataset.option || ''
        if (input.type === 'checkbox')
          input.checked = defaults ? ['particles', 'lighting', 'parallax'].includes(opt) : Boolean(value)
        else
          input.value = defaults
            ? { music: '25', effects: '100', ambient: '35' }[opt] || input.defaultValue
            : String(value)
        input.dispatchEvent(new Event('input'))
      }
    }
    setVolumeFromUI(defaults ? 0.6 : volume)
    audio.setMuted(defaults ? false : muted)
    audio.setReducedAudio(defaults ? null : reduced)
    const nextChannels = defaults ? channelDefaults : savedChannels
    for (const [ch, val] of Object.entries(nextChannels)) audio.setChannelVolume?.(ch, val)
    syncChannelInputs()
    syncReducedAudioUI()
    syncMuteIcons()
  }
  function select(title: string) {
    for (const [name, section] of sections) section.hidden = name !== title
    for (const node of nav.querySelectorAll('button')) {
      const active = node.dataset.category === title
      node.ariaPressed = String(active)
      if (active && host.open) node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    panel.scrollTop = 0
  }
  function category(name: string) {
    const el = document.createElement('section')
    el.setAttribute('aria-label', name)
    sections.set(name, el)
    panel.append(el)
    el.id = 'station-' + name.toLowerCase()
    const tab = button(name, () => select(name))
    tab.dataset.category = name
    tab.setAttribute('aria-controls', el.id)
    nav.append(tab)
    return el
  }
  const audioGroup = category('Audio'),
    display = category('Display'),
    control = category('Controls'),
    access = category('Accessibility'),
    privacy = category('Privacy')
  const plate = document.createElement('div')
  plate.className = 'scope-preview'
  const caption = document.createElement('span')
  caption.textContent = 'LAB / Service bay'
  function refreshPreview() {
    const avatar = document.querySelector('.locker-launch .flight-suit, .locker-launch svg')
    plate.replaceChildren(caption)
    if (!avatar) return
    const preview = avatar.cloneNode(true) as Element
    preview.setAttribute('aria-hidden', 'true')
    preview.removeAttribute('id')
    preview.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'))
    plate.prepend(preview)
  }
  display.append(plate)
  const theme = controls.find((row) => row.querySelector('#theme-select'))
  if (theme) {
    theme.classList.add('console-theme')
    panel.insertBefore(theme, audioGroup)
  }
  for (const row of controls) {
    if (row === theme) continue
    const input = row.querySelector<HTMLInputElement>('input')
    const option = input?.dataset.option ?? ''
    if (input?.type === 'range') {
      const n = document.createElement('output')
      n.ariaHidden = 'true'
      const show = () => {
        const percent = input.value + '%'
        n.textContent = percent
        input.setAttribute('aria-valuetext', percent)
        input.style.setProperty('--level', percent)
      }
      input.addEventListener('input', show)
      show()
      row.classList.add('mix-level')
      row.append(n)
    }
    // The volume slider is a custom div slider updated by the audio bridge.
    if (row.contains(track)) {
      const n = document.createElement('output')
      n.ariaHidden = 'true'
      const show = () => {
        n.textContent = (track.getAttribute('aria-valuenow') || '0') + '%'
      }
      new MutationObserver(show).observe(track, {
        attributes: true,
        attributeFilter: ['aria-valuenow'],
      })
      show()
      row.classList.add('mix-level', 'volume-level')
      row.append(n)
    }
    if (input?.type === 'range' || row.id === 'btn-reduced-audio' || row.contains(track))
      audioGroup.append(row)
    else if (
      ['contrast', 'distinguish', 'large', 'quiet'].includes(option) ||
      row.dataset.preference === 'still'
    )
      access.append(row)
    else display.append(row)
  }
  panel.querySelector('.orbit-controls')?.remove()
  const channelDefs: Array<[string, string]> = [
    ['footsteps', 'Footsteps'],
    ['equipment', 'Equipment & UI'],
    ['ambient', 'Room ambience'],
    ['danger', 'Danger music & alarms'],
  ]
  const channelGroup = document.createElement('div')
  channelGroup.className = 'channel-controls-group'
  for (const [key, labelText] of channelDefs) {
    const row = document.createElement('label')
    row.className = 'mix-level'
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.id = 'audio-ch-' + key
    slider.min = '0'
    slider.max = '100'
    slider.dataset.channel = key
    slider.setAttribute('aria-label', labelText)
    const output = document.createElement('output')
    output.ariaHidden = 'true'
    const initial = Math.round((audio.getChannelVolume?.(key) ?? channelDefaults[key]) * 100)
    slider.value = String(initial)
    output.textContent = initial + '%'
    slider.setAttribute('aria-valuetext', initial + '%')
    slider.style.setProperty('--level', initial + '%')
    slider.addEventListener('input', () => {
      const pct = Number(slider.value)
      output.textContent = pct + '%'
      slider.setAttribute('aria-valuetext', pct + '%')
      slider.style.setProperty('--level', pct + '%')
      audio.setChannelVolume?.(key, pct / 100)
    })
    channelInputs.push({ key, input: slider, output })
    row.append(labelText, slider, output)
    channelGroup.append(row)
  }
  audioGroup.append(channelGroup)
  const sample = button('Test hatch', () => {
    sfx('hatch')
    sample.disabled = true
    setTimeout(() => (sample.disabled = false), 900)
  })
  audioGroup.append(sample)
  const flightControlsBtn = button('Flight & camera controls', () => {
    close()
    const dlg = document.getElementById('flight-help') as HTMLDialogElement | null
    if (dlg && !dlg.open) dlg.showModal()
  })
  flightControlsBtn.id = 'btn-open-flight-help'
  control.append(flightControlsBtn)
  // Keep the existing in-match shortcut panel and this dialog in sync.
  const copies: Array<() => void> = []
  for (const original of document.querySelectorAll<HTMLSelectElement>('#flight-help [id^="access-"]')) {
    const label = document.createElement('label')
    const copy = original.cloneNode(true) as HTMLSelectElement
    copy.removeAttribute('id')
    copy.onchange = () => {
      original.value = copy.value
      original.dispatchEvent(new Event('change'))
    }
    const sync = () => {
      copy.value = original.value
    }
    original.addEventListener('change', sync)
    copies.push(sync)
    const title = (original.parentElement?.firstChild?.textContent || '').trim()
    if (title) copy.setAttribute('aria-label', title)
    label.append(title, copy)
    ;(['access-hold', 'access-letters', 'access-mapKey', 'access-panels', 'access-reading'].includes(
      original.id,
    )
      ? control
      : access
    ).append(label)
  }
  privacy.innerHTML =
    '<h3>Shared screen</h3><p>Mask the lobby code when sharing your screen. Copy still uses the real code. A room code lets other people join your lobby.</p>'
  const mask = document.createElement('input')
  mask.type = 'checkbox'
  const maskLabel = document.createElement('label')
  maskLabel.append('Mask room codes', mask)
  privacy.append(maskLabel)
  const saveMask = () => {
    document.documentElement.toggleAttribute('data-mask-code', mask.checked)
    try {
      localStorage.setItem('parasite.mask', String(mask.checked))
    } catch {}
  }
  try {
    mask.checked = localStorage.getItem('parasite.mask') === 'true'
  } catch {}
  mask.oninput = saveMask
  saveMask()
  const close = () => toggleAudioSettingsPanel(false)
  foot.append(
    button('Defaults', () => restore(true)),
    button('Cancel', () => {
      restore()
      close()
    }),
    button('Done', close),
  )
  host.append(head, nav, panel, foot)
  host.addEventListener('keydown', (e) => e.stopPropagation())
  host.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  host.onclick = (e) => {
    if (e.target === host) {
      const b = host.getBoundingClientRect()
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close()
    }
  }
  window.addEventListener('settings-open', () => {
    if (host.open) return
    refreshPreview()
    copies.forEach((fn) => fn())
    cache()
    select('Audio')
    host.showModal()
    nav.scrollLeft = nav.scrollTop = 0
    nav.querySelector('button')?.focus({ preventScroll: true })
  })
  window.addEventListener('settings-close', () => host.close())
}
function radio() {
  const panel = element<HTMLDialogElement>('chat-panel')
  const title = element('chat-title')
  buildReceiver()
  const callSign = document.createElement('bdi')
  callSign.className = 'call-sign'
  panel.querySelector('.chat-frequency')?.after(callSign)
  new MutationObserver(() => {
    const self = G.players.find((person) => person.id === G.playerId)
    callSign.textContent = panel.open && self ? self.name : ''
    callSign.title = callSign.textContent
  }).observe(panel, { attributes: true, attributeFilter: ['open'] })
  title.textContent = 'Communications'
  const meter = document.createElement('span')
  meter.className = 'radio-wave'
  meter.ariaHidden = 'true'
  for (const h of [6, 12, 18, 11, 15, 8]) {
    const bar = document.createElement('i')
    bar.style.height = h + 'px'
    meter.append(bar)
  }
  title.append(meter)
  const dock = button('Side', () => panel.classList.toggle('left-bank'))
  dock.ariaLabel = 'Switch radio side'
  const grow = button('Expand', () => {
    grow.textContent = panel.classList.toggle('wide-band') ? 'Compact' : 'Expand'
  })
  title.after(dock, grow)
  for (const id of ['chat-input', 'meeting-chat-input']) element(id).dir = 'auto'
  const messages = element('meeting-messages')
  const latest = button('New messages ↓', () => {
    messages.scrollTop = messages.scrollHeight
    messages.focus({ preventScroll: true })
    latest.hidden = true
  })
  latest.id = 'meeting-latest'
  latest.hidden = true
  messages.after(latest)
  window.addEventListener('meeting-unread', () => {
    latest.hidden = false
  })
  messages.onscroll = () => {
    if (messages.scrollTop + messages.clientHeight >= messages.scrollHeight - 4) latest.hidden = true
  }
  new MutationObserver(() => {
    if (!panel.open || prefersReducedMotion()) return
    title.getAnimations().forEach((a) => a.cancel())
    title.animate([{ color: '#88fff0' }, { color: '#fff' }], { duration: 480 })
    const bars = title.querySelectorAll('i')
    bars.forEach((bar, i) => {
      bar.getAnimations().forEach((a) => a.cancel())
      bar.animate([{ transform: 'scaleY(.25)' }, { transform: 'scaleY(1)' }, { transform: 'scaleY(.25)' }], {
        duration: 280,
        delay: i * 28,
        iterations: 2,
      })
    })
  }).observe(element('chat-messages'), { childList: true, subtree: true })
}
function notices() {
  const game = element('screen-game')
  const rail = document.createElement('div')
  rail.id = 'event-rail'
  rail.append(element('action-feedback'), ...game.querySelectorAll('.crew-signal'))
  game.append(rail)
  const history = document.createElement('dialog')
  history.className = 'ship-dialog logbook'
  history.setAttribute('aria-label', 'Recent notifications')
  const list = document.createElement('ol')
  history.append(
    button('Return', () => history.close()),
    list,
  )
  document.body.append(history)
  const review = button('Notifications', () => {
    closeCommandMenu(false)
    history.showModal()
  })
  review.className = 'action-btn'
  ;(document.getElementById('pause-utils') ?? element('mission-command-menu')).append(review)
  window.addEventListener('station-notice', (e) => {
    if (G.phase !== 'gameplay') return
    const { msg, type } = (e as CustomEvent).detail
    const last = list.firstElementChild as HTMLElement | null
    if (last && last.dataset.msg === msg) {
      const count = Number(last.dataset.count) + 1
      last.dataset.count = String(count)
      last.textContent = msg + ' ×' + count
      return
    }
    const row = document.createElement('li')
    row.dataset.msg = msg
    row.dataset.count = '1'
    row.className = type
    row.textContent = msg
    list.prepend(row)
    if (list.childElementCount > 30) list.lastChild?.remove()
  })
  function clear() {
    history.close()
    list.replaceChildren()
    const feedback = element('action-feedback')
    feedback.hidden = true
    feedback.replaceChildren()
    delete feedback.dataset.message
  }
  new MutationObserver(() => {
    if (element('screen-landing').classList.contains('active')) clear()
  }).observe(element('screen-landing'), {
    attributes: true,
    attributeFilter: ['class'],
  })
  socket.on('disconnect', clear)
  socket.on('phase_changed', clear)
  socket.on('game_over', clear)
}
export function installConsole() {
  settings()
  radio()
  notices()
  hearing()
}

// A quote is always a draft. The sender decides whether to share it.
function hearing() {
  buildChamber()
  const drawer = document.createElement('dialog')
  drawer.id = 'briefing-notes'
  drawer.className = 'ship-dialog'
  drawer.ariaLabel = 'Review observations'
  document.body.append(drawer)
  const draft = element<HTMLInputElement>('meeting-chat-input')
  const table = button('Table', () => {
    const roster = element('vote-preview')
    const on = roster.classList.toggle('crew-table')
    table.textContent = on ? 'List' : 'Table'
    table.ariaPressed = String(on)
  })
  table.id = 'table-switch'
  // Keep the responsive default until the player explicitly chooses a view.
  const wide = matchMedia('(min-width: 1150px)')
  let chosen = false
  table.addEventListener('click', () => { chosen = true })
  const syncRoster = () => {
    if (chosen) return
    element('vote-preview').classList.toggle('crew-table', wide.matches)
    table.ariaPressed = String(wide.matches)
    table.textContent = wide.matches ? 'List' : 'Table'
  }
  syncRoster()
  wide.addEventListener('change', syncRoster)
  const roster = element('meeting-vote-wrap')
  roster.prepend(table)
  const entry = button('Review clues', () => {
    drawer.replaceChildren(button('Back to discussion', () => drawer.close()))
    const details = document.createElement('p')
    const clues =
      (
        G as typeof G & {
          clueEvents?: Array<{ text: string; t: number | null }>
        }
      ).clueEvents || []
    details.textContent = clues.length
      ? 'Choose a clue to put a copy in your draft. Check it before sharing with the crew.'
      : 'No observations recorded this round.'
    const search = document.createElement('input')
    search.type = 'search'
    search.placeholder = 'Search my observations'
    search.ariaLabel = search.placeholder
    search.oninput = () => {
      for (const item of drawer.querySelectorAll<HTMLElement>('[data-quote]'))
        item.hidden = !item.textContent?.toLowerCase().includes(search.value.trim().toLowerCase())
    }
    drawer.append(details)
    if (clues.length) drawer.append(search)
    for (const clue of clues.slice().reverse()) {
      const quote = (clue.t == null ? '' : clue.t + 's · ') + clue.text
      const copy = button(quote, () => {
        if (G.phase !== 'meeting' || !G.isAlive || draft.disabled) return
        const next = [draft.value, quote].filter(Boolean).join(' ')
        if (next.length > draft.maxLength) {
          details.textContent = 'Shorten your draft to fit this observation.'
          return
        }
        draft.value = next
        draft.dispatchEvent(new Event('input', { bubbles: true }))
        drawer.close()
        draft.focus({ preventScroll: true })
      })
      copy.disabled = !G.isAlive || draft.disabled
      copy.dataset.quote = ''
      drawer.append(copy)
    }
    drawer.showModal()
  })
  entry.id = 'review-clues'
  document.querySelector('.meeting-context-row')?.append(entry)
  socket.on('disconnect', () => drawer.close())
  new MutationObserver(() => {
    if (!element('screen-meeting').classList.contains('active')) drawer.close()
  }).observe(element('screen-meeting'), {
    attributes: true,
    attributeFilter: ['class'],
  })
}
