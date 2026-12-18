// Early HTML shell. Socket callbacks, never the artwork, finish a request.
window.GameLoading = (() => {
  const screen = document.getElementById('reconnecting-overlay');
  const application = document.getElementById('application');
  const title = document.getElementById('airlock-title');
  const detail = document.getElementById('airlock-detail');
  const recoveryButton = screen.querySelector('.airlock-recovery');
  const messages = {
    boot: ['Bringing systems online', 'Preparing the station controls.'],
    connection: ['Contacting station', 'Waiting for a radio link.'],
    restore: ['Reconnecting', 'Restoring your session.'],
    create: ['Creating room', 'Preparing your crew lobby.'],
    join: ['Joining crew', 'Waiting for clearance from the station.'],
    round: ['Preparing the deck', 'Waiting for your private assignment.'],
    meeting: ['Opening hearing', 'Waiting for the station to call the crew.'],
    leave: ['Leaving room', 'Waiting for confirmation from the station.'],
    exit: ['Exiting mission', 'Waiting for confirmation of your departure.'],
  };
  let active;
  let previousFocus;
  let lastIncident = '';

  function schedule(request, delay, action) {
    request.timers.push(setTimeout(() => {
      if (request === active) action();
    }, delay));
  }

  function clear() {
    active?.timers.forEach(clearTimeout);
    active = null;
    recoveryButton.hidden = true;
  }

  function reveal(request) {
    previousFocus ??= document.activeElement;
    application.inert = true;
    const options = ['echo','shadow','thread'].filter(value => value !== lastIncident);
    lastIncident = options[Math.floor(Math.random() * options.length)];
    screen.dataset.incident = lastIncident;
    screen.hidden = false;
    screen.classList.remove('hidden');
    screen.scrollTop = screen.querySelector('.airlock-copy').scrollTop = 0;
    title.focus({preventScroll: true});
    schedule(request, 4200, () => {
      detail.textContent = 'Still waiting for the station to respond.';
    });
    const recovery = request.recovery;
    if (recovery) {
      recoveryButton.textContent = recovery.label;
      schedule(request, recovery.delay ?? 5000, () => {
        recoveryButton.hidden = false;
        recoveryButton.scrollIntoView({block:'nearest'});
      });
    }
  }

  function begin(mode, {delay = 150, recovery, returnFocus, mapId, compact = false} = {}) {
    if (active?.mode === mode) return active;
    if (!Object.hasOwn(messages, mode)) return;
    clear();
    const request = active = {mode, recovery, timers: []};
    screen.dataset.stage = mode;
    screen.dataset.map = ['station_core','outpost_ring'].includes(mapId) ? mapId : '';
    screen.dataset.compact = String(compact);
    [title.textContent, detail.textContent] = messages[mode];
    previousFocus ??= returnFocus;
    if (screen.hidden && delay > 0) schedule(request, delay, () => reveal(request));
    else reveal(request);
    return request;
  }

  function end(current = active) {
    if (!active || (current !== active && current !== active.mode)) return;
    clear();
    if (!screen.hidden) {
      screen.hidden = true;
      screen.classList.add('hidden');
      application.inert = false;
      if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
    }
    previousFocus = null;
  }

  function inline(element, pending) {
    element?.toggleAttribute('data-waiting', Boolean(pending));
  }

  screen.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Tab') {
      event.preventDefault();
      (recoveryButton.hidden ? title : recoveryButton).focus();
    }
  });
  recoveryButton.addEventListener('click', () => active?.recovery?.run());
  begin('boot', {recovery: {label: 'Reload game', delay: 8000, run: () => location.reload()}});
  return {begin, end, inline, get visible() { return !screen.hidden; }};
})();
