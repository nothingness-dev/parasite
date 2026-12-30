// Early HTML shell. Socket callbacks, never the artwork, finish a request.
window.GameLoading = (() => {
  const screen = document.getElementById('reconnecting-overlay');
  const application = document.getElementById('application');
  const title = document.getElementById('airlock-title');
  const detail = document.getElementById('airlock-detail');
  const codeBadge = document.getElementById('airlock-code');
  const stageCodes = {
    boot: 'BOOT',
    connection: 'LINK',
    restore: 'SYNC',
    create: 'LOBBY',
    join: 'DOCK',
    round: 'DECK',
    meeting: 'COURT',
    leave: 'EXIT',
    exit: 'EXIT',
  };
  function syncCodeBadge(mode, failed) {
    if (!codeBadge) return;
    codeBadge.textContent = failed ? 'FAULT' : (stageCodes[mode] || 'WAIT');
  }
  const actionsWrap = screen.querySelector('.airlock-actions');
  const recoveryButton = screen.querySelector('.airlock-recovery');
  const secondaryButton = screen.querySelector('.airlock-secondary');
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

  function clearRecoveryTimers(request) {
    if (!request?.recoveryTimers) return;
    request.recoveryTimers.forEach(clearTimeout);
    request.recoveryTimers = [];
  }

  function syncActionsVisibility() {
    if (!actionsWrap) return;
    actionsWrap.hidden = recoveryButton.hidden && secondaryButton.hidden;
  }

  function clear() {
    active?.timers.forEach(clearTimeout);
    clearRecoveryTimers(active);
    active = null;
    recoveryButton.hidden = true;
    secondaryButton.hidden = true;
    syncActionsVisibility();
    delete screen.dataset.failed;
  }

  function applyRecovery(request) {
    clearRecoveryTimers(request);
    const bind = (button, spec) => {
      if (!spec) {
        button.hidden = true;
        return;
      }
      button.textContent = spec.label;
      const delay = spec.delay ?? 5000;
      if (delay <= 0) {
        button.hidden = false;
        syncActionsVisibility();
        button.scrollIntoView({block:'nearest'});
      } else {
        button.hidden = true;
        request.recoveryTimers.push(setTimeout(() => {
          if (request !== active) return;
          button.hidden = false;
          syncActionsVisibility();
          button.scrollIntoView({block:'nearest'});
        }, delay));
      }
    };
    bind(recoveryButton, request.recovery);
    bind(secondaryButton, request.secondaryRecovery);
    syncActionsVisibility();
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
    if (!request.customDetail && !request.failed) {
      schedule(request, 4200, () => {
        if (!request.customDetail && !request.failed) {
          detail.textContent = 'Still waiting for the station to respond.';
        }
      });
    }
    applyRecovery(request);
  }

  function begin(mode, {delay = 150, recovery, secondaryRecovery, returnFocus, mapId, compact = false, title: nextTitle, detail: nextDetail, failed = false} = {}) {
    if (active?.mode === mode) return active;
    if (!Object.hasOwn(messages, mode)) return;
    clear();
    const request = active = {
      mode,
      recovery,
      secondaryRecovery,
      timers: [],
      recoveryTimers: [],
      customDetail: typeof nextDetail === 'string',
      failed: Boolean(failed),
    };
    screen.dataset.stage = mode;
    screen.dataset.map = ['station_core','outpost_ring'].includes(mapId) ? mapId : '';
    screen.dataset.compact = String(compact);
    if (failed) screen.dataset.failed = 'true';
    else delete screen.dataset.failed;
    syncCodeBadge(mode, Boolean(failed));
    title.textContent = nextTitle ?? messages[mode][0];
    detail.textContent = nextDetail ?? messages[mode][1];
    previousFocus ??= returnFocus;
    if (screen.hidden && delay > 0 && !failed) schedule(request, delay, () => reveal(request));
    else reveal(request);
    return request;
  }

  function update({stage, title: nextTitle, detail: nextDetail, recovery, secondaryRecovery, mapId, compact, failed} = {}) {
    if (!active) return;
    if (stage && Object.hasOwn(messages, stage)) {
      active.mode = stage;
      screen.dataset.stage = stage;
    }
    if (mapId !== undefined) {
      screen.dataset.map = ['station_core','outpost_ring'].includes(mapId) ? mapId : '';
    }
    if (compact !== undefined) {
      screen.dataset.compact = String(Boolean(compact));
    }
    if (failed !== undefined) {
      active.failed = Boolean(failed);
      if (active.failed) screen.dataset.failed = 'true';
      else delete screen.dataset.failed;
    }
    syncCodeBadge(active.mode, active.failed);
    if (typeof nextTitle === 'string') title.textContent = nextTitle;
    else if (stage && Object.hasOwn(messages, stage)) title.textContent = messages[stage][0];
    if (typeof nextDetail === 'string') {
      active.customDetail = true;
      detail.textContent = nextDetail;
    } else if (stage && Object.hasOwn(messages, stage)) {
      active.customDetail = false;
      detail.textContent = messages[stage][1];
    }
    if (recovery !== undefined) active.recovery = recovery;
    if (secondaryRecovery !== undefined) active.secondaryRecovery = secondaryRecovery;
    if (screen.hidden && active.failed) {
      active.timers.forEach(clearTimeout);
      active.timers = [];
      reveal(active);
    } else if (!screen.hidden && (recovery !== undefined || secondaryRecovery !== undefined)) {
      applyRecovery(active);
    }
    return active;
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
      const stops = [title];
      if (!recoveryButton.hidden) stops.push(recoveryButton);
      if (!secondaryButton.hidden) stops.push(secondaryButton);
      const index = stops.indexOf(document.activeElement);
      const step = event.shiftKey ? -1 : 1;
      const next = index < 0 ? (event.shiftKey ? stops.length - 1 : 0) : (index + step + stops.length) % stops.length;
      stops[next].focus();
    }
  });
  recoveryButton.addEventListener('click', () => active?.recovery?.run());
  secondaryButton.addEventListener('click', () => active?.secondaryRecovery?.run());
  begin('boot', {recovery: {label: 'Reload game', delay: 8000, run: () => location.reload()}});
  return {begin, update, end, inline, get visible() { return !screen.hidden; }, get stage() { return active?.mode || ''; }};
})();
