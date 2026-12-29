import { button, element } from '../game'

export function installSignals() {
  const alert = document.createElement('output')
  alert.className = 'crew-signal'
  alert.hidden = true
  element('screen-game').append(alert)
  const call = button('Request help · reveal my name and station', () => {
    const alarm = G.activeSabotage?.type
    if (!alarm || alarm === 'comms' || G.isMoving || !G.isAlive || G.phase !== 'gameplay' || !socket.connected) return
    socket.emit('signal_station', { roomId: G.roomId, playerId: G.playerId, alarm })
  })
  call.className = 'action-btn'
  element('mission-command-menu').append(call)
  let timer = 0
  function clear() {
    clearTimeout(timer)
    alert.hidden = true
    alert.textContent = ''
  }
  function update() {
    call.hidden =
      G.phase !== 'gameplay' ||
      !G.isAlive ||
      !G.activeSabotage ||
      G.activeSabotage.type === 'comms' ||
      G.isMoving
    if (!G.activeSabotage) clear()
  }
  window.addEventListener('station-rendered', update)
  update()
  socket.on('clue_event', (data) => {
    if (data?.type !== 'beacon' || typeof data.text !== 'string' || G.phase !== 'gameplay') return
    clear()
    alert.hidden = false
    alert.textContent = data.text.slice(0, 120)
    timer = window.setTimeout(clear, 4500)
  })
  const captions: Record<string, string> = {
    hatch: 'Hatch moving',
    patch: 'Circuit connected',
    moveStart: 'Motor engaged',
    taskComplete: 'Work complete',
    fixComplete: 'System repaired',
    doorsLocked: 'Door lockdown alarm',
    commsDown: 'Communications offline',
    sabotageAlarm: 'Sabotage alarm',
    reactorMeltdown: 'Reactor meltdown alarm',
    bodyReport: 'Body reported',
    meetingCalled: 'Emergency meeting called',
    vent: 'Vent hatch activity',
    notify: 'Radio message',
    error: 'Action failed',
  }
  function showCaption(text: string, duration = 2200) {
    if (document.documentElement.dataset.captions !== 'on' || G.phase !== 'gameplay') return
    clear()
    alert.textContent = new Date().toLocaleTimeString('en-GB') + ' · ' + text
    alert.hidden = false
    timer = window.setTimeout(clear, duration)
  }
  window.addEventListener('local-cue', (event) => {
    const key = (event as CustomEvent<string>).detail
    if (
      document.documentElement.dataset.captions !== 'on' ||
      G.phase !== 'gameplay' ||
      !alert.hidden ||
      !Object.hasOwn(captions, key)
    )
      return
    showCaption(captions[key], 1800)
  })
  socket.on('vent_disturbance', (data) => {
    if (!data?.room) return
    showCaption(data.direction === 'exit' ? `Vent opened in ${data.room}` : `Vent disturbance in ${data.room}`, 2800)
  })
  socket.on('contamination_updated', (data) => {
    if (!data?.room || !((data.level ?? 0) >= 1)) return
    showCaption(`Bio-residue in ${data.room} (${data.stage || 'TRACE'})`, 2800)
  })
  socket.on('station_event_warning', (data) => {
    if (!data?.label) return
    showCaption(`Event warning: ${data.label}`, 3000)
  })
  socket.on('station_event_started', (data) => {
    if (!data?.label) return
    showCaption(`Event active: ${data.label}`, 3000)
  })
  socket.on('phase_changed', clear)
  socket.on('disconnect', clear)
}
