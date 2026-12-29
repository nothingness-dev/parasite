import { roles, identify, infected, colors, describeLimit, type Role } from './catalog'
import { badge, insignia } from './badges'
import { chamber } from './chamber'
import { portrait } from './portraits'
import { rail } from './clock'
import './roles.css'

interface Assignment {
  role: string
  variant?: string
  parasiteIds?: string[]
  parasiteTeam?: string[]
  killCooldown?: number
}

function addGuide() {
  const manual = document.querySelector('#screen-how .how-grid')
  if (!manual) return
  const section = document.createElement('div')
  section.className = 'how-card vb-guide'
  section.innerHTML =
    '<h3>Role field guide</h3>' +
    '<div class="vb-guide-grid">' +
    (Object.keys(roles) as Role[])
      .map((key) => {
        const entry = roles[key]
        return `<article class="vb-guide-role" data-role="${key}">
          <h4>${insignia(infected(key) ? 'parasite' : 'human', key)}<b>${key}</b></h4>
          <p><strong>Goal:</strong> ${entry.goal}</p>
          <p><strong>Ability:</strong> ${entry.ability}</p>
          <p><strong>Range:</strong> ${entry.range.label}</p>
          <p class="vb-guide-limit"><strong>Limit:</strong> ${entry.limit}</p>
          <p class="vb-guide-counter"><strong>Counterplay:</strong> ${entry.counterplay}</p>
        </article>`
      })
      .join('') +
    '</div>'
  manual.append(section)
}

export function installRoles() {
  const screen = document.getElementById('screen-role')!
  const find = <T extends HTMLElement = HTMLElement>(name: string) =>
    screen.querySelector<T>('.vb-' + name)!
  let assignment: { key: Role; allies: string[]; killCooldown?: number } | undefined
  let concealed = false
  let clock: ReturnType<typeof rail>
  let events: AbortController | undefined

  function paint(play = false) {
    const data = find('data')
    const art = find('pilot')
    const button = find<HTMLButtonElement>('privacy')
    screen.classList.toggle('vb-play', play && !concealed)
    button.textContent = concealed ? 'Show role' : 'Hide role'
    if (!assignment || concealed) {
      for (const token of ['--beam', '--tint', '--core']) screen.style.removeProperty(token)
      art.replaceChildren()
      data.innerHTML = '<h2>Sealed</h2><p>Private assignment hidden.</p>'
      return
    }
    const { key, allies, killCooldown } = assignment
    const entry = roles[key]
    screen.style.cssText += ';' + colors(key)
    const liveSettings =
      Number.isFinite(Number(killCooldown)) && Number(killCooldown) > 0
        ? { killCooldown: Number(killCooldown) }
        : typeof G !== 'undefined'
          ? (G as { settings?: Record<string, unknown> })?.settings
          : undefined
    data.innerHTML = `<div class="vb-id"><span class="vb-seal"></span>
      <span>${infected(key) ? 'Infected' : 'Crew'}</span></div>
      <h2>${key}</h2>
      <dl class="vb-facts">
        <div class="vb-fact"><dt>Goal</dt><dd>${entry.goal}</dd></div>
        <div class="vb-fact"><dt>Ability</dt><dd>${entry.ability}</dd></div>
        <div class="vb-fact vb-fact-limit"><dt>Limit</dt><dd>${describeLimit(entry, liveSettings)}</dd></div>
        <div class="vb-fact vb-fact-counter"><dt>Counterplay</dt><dd>${entry.counterplay}</dd></div>
      </dl>`
    if (allies.length) {
      const names = document.createElement('p')
      names.className = 'vb-team'
      names.textContent = 'Allies · ' + allies.join(' / ')
      data.append(names)
    }
    data.scrollTop = 0
    find('seal').innerHTML = badge(key)
    art.innerHTML = portrait(key)
  }
  function protect() {
    if (concealed) return
    concealed = true
    if (assignment) paint()
  }
  function end() {
    events?.abort()
    events = undefined
    clock?.stop()
    if (assignment) {
      assignment = undefined
      paint()
      find('data').replaceChildren()
    }
    concealed = false
  }
  function prepare() {
    end()
    events = new AbortController()
    const options = { signal: events.signal }
    window.addEventListener('blur', protect, options)
    window.addEventListener('pagehide', protect, options)
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) protect()
      },
      options,
    )
    if (document.hidden || !document.hasFocus()) protect()
  }
  function show(
    data: Assignment,
    self: string,
    value: number,
    duration: number,
    locked: boolean,
    monotonic = false,
  ) {
    if (assignment) return
    if (!events) prepare()
    if (locked || document.documentElement.dataset.privacy === 'sealed') protect()
    const key = identify(data.role, data.variant)
    const allies =
      infected(key) && self
        ? (data.parasiteTeam?.filter(
            (name, i) => name && data.parasiteIds?.[i] && data.parasiteIds[i] !== self,
          ) ?? [])
        : []
    assignment = { key, allies, killCooldown: data.killCooldown }
    if (!clock) {
      find('wall').innerHTML = chamber()
      clock = rail(find('time'), find('cells'))
      find('privacy').addEventListener('click', () => {
        if (assignment && !document.hidden) {
          concealed = !concealed
          paint()
        }
      })
    }
    clock.run(value, duration, monotonic)
    const remaining = monotonic ? Math.max(0, Number(value) || 0) : Math.max(0, value - Date.now())
    paint(remaining >= 2000)
  }
  function resume(value: number, duration: number, monotonic = false) {
    if (assignment) clock.run(value, duration, monotonic)
  }
  addGuide()
  Object.assign(window, { RoleBriefing: { show, prepare, end, protect, resume, insignia } })
  window.dispatchEvent(new Event('briefing-ready'))
}
