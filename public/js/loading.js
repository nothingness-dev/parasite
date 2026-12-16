window.GameLoading = (() => {
  const screen = document.getElementById('reconnecting-overlay');
  const application = document.getElementById('application');
  const title = document.getElementById('airlock-title');
  const detail = document.getElementById('airlock-detail');
  const room = document.getElementById('airlock-room');
  const recoveryButton = screen.querySelector('.airlock-recovery');
  const messages = {
    boot: ['Loading station', 'Preparing the game interface.'],
    connection: ['Establishing contact', 'Waiting for a response from the station.'],
    restore: ['Reconnecting', 'Restoring your place aboard the station.'],
    create: ['Creating room', 'Setting up your crew’s lobby.'],
    join: ['Joining crew', 'Checking the room and reserving your place.'],
    round: ['Assigning roles', 'Waiting for your private assignment.'],
    meeting: ['Opening hearing', 'Waiting for the station to call the crew.'],
    leave: ['Leaving room', 'Waiting for the station to close your entry.'],
    exit: ['Exiting mission', 'Waiting for confirmation of your departure.'],
  };
  let mode = null;
  let openTimer;
  let recoveryTimer;
  let previousFocus;
  let recover;

  function reveal() {
    previousFocus ??= document.activeElement;
    application.inert = true;
    screen.hidden = false;
    screen.classList.remove('hidden');
    title.focus({preventScroll: true});
  }

  function begin(next, {roomCode, delay = 360, recovery, returnFocus} = {}) {
    if (mode === next) return;
    clearTimeout(openTimer);
    clearTimeout(recoveryTimer);
    mode = next;
    [title.textContent, detail.textContent] = messages[mode];
    room.hidden = !roomCode;
    room.querySelector('b').textContent = roomCode || '';
    previousFocus ??= returnFocus;
    recoveryButton.hidden = true;
    recover = recovery?.run;
    if (recovery) {
      recoveryButton.textContent = recovery.label;
      recoveryTimer = setTimeout(() => { recoveryButton.hidden = false; }, recovery.delay ?? 5000);
    }
    if (screen.hidden) {
      if (delay) openTimer = setTimeout(reveal, delay);
      else reveal();
    }
  }

  function end(current = mode) {
    if (current !== mode) return;
    mode = null;
    clearTimeout(openTimer);
    clearTimeout(recoveryTimer);
    recover = null;
    if (!screen.hidden) {
      screen.hidden = true;
      screen.classList.add('hidden');
      application.inert = false;
      previousFocus?.focus({preventScroll: true});
    }
    previousFocus = null;
  }

  function inline(element, pending) {
    element?.toggleAttribute('data-waiting', Boolean(pending));
  }

  recoveryButton.addEventListener('click', () => recover?.());
  document.getElementById('loading-crew-icon').innerHTML = icon('human', 70);
  begin('boot', {recovery: {label: 'Reload game', delay: 8000, run: () => location.reload()}});
  return {begin, end, inline, get visible() { return !screen.hidden; }};
})();
