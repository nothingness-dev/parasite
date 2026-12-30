// Clue feed, evidence drawer state, and truth timeline rendering.
const EVENT_ICONS = {
  task: 'tasks', kill: 'skull', report: 'report', meeting: 'bell', vote: 'ballot',
  sabotage: 'sabotage', cleanup: 'clean', camera: 'camera', start: 'gamepad',
  vent: 'vent', inspect: 'inspect', protect: 'protect', save: 'protect', evidence: 'report',
  move: 'move', exit: 'exit', beacon: 'beacon', claim: 'claim',
  contaminate: 'radioactive', purge: 'clean', spoof: 'warning',
};

function formatEventTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function addClueEvent(type, text, elapsed, room = null) {
  const clue = { room, type: type || 'evidence', text: String(text || 'Unknown clue'), t: Number.isFinite(Number(elapsed)) ? Number(elapsed) : null };
  const previous = G.clueEvents[G.clueEvents.length - 1];
  if (previous && previous.type === clue.type && previous.text === clue.text && previous.t === clue.t) return;
  G.clueEvents.push(clue);
  if (G.clueEvents.length > 100) G.clueEvents.shift();
  renderClueFeed(); saveGameState();
}

let evidenceOpen = false;
let evidenceCloseTimer = null;
let evidenceReturnFocus = null;
let evidenceSeenKey = '';
function latestEvidenceKey() {
  return JSON.stringify(G.clueEvents[G.clueEvents.length - 1] || null);
}
function syncEvidenceIndicator() {
  const button = document.getElementById('btn-evidence');
  const count = document.getElementById('evidence-trigger-count');
  if (!button || !count) return;
  if (evidenceOpen || !G.clueEvents.length) evidenceSeenKey = latestEvidenceKey();
  const unread = G.clueEvents.length > 0 && evidenceSeenKey !== latestEvidenceKey();
  count.textContent = String(G.clueEvents.length);
  button.classList.toggle('has-unread', unread);
  button.setAttribute('aria-label', `Evidence, ${G.clueEvents.length} observations${unread ? ', unread updates' : ''} (Q)`);
}
function toggleEvidence() {
  if (evidenceOpen) { closeEvidence(); return; }
  if (!document.getElementById('screen-game')?.classList.contains('active')) return;
  const overlay = document.getElementById('evidence-overlay');
  const drawer = document.getElementById('evidence-drawer');
  if (!overlay || !drawer) return;
  if (evidenceCloseTimer) clearTimeout(evidenceCloseTimer);
  evidenceCloseTimer = null;
  evidenceReturnFocus = document.activeElement;
  if (isMobileGameLayout()) closeGamePanel(false);
  setChatOpen(false, false); closeSabotagePanel(false);
  evidenceOpen = true;
  overlay.hidden = false;
  drawer.inert = false;
  document.getElementById('btn-evidence').setAttribute('aria-expanded', 'true');
  syncEvidenceIndicator();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!evidenceOpen) return;
    overlay.classList.add('is-open');
    const list = document.getElementById('clue-feed-list');
    list.scrollTop = list.scrollHeight;
    document.getElementById('btn-close-evidence')?.focus({preventScroll:true});
  }));
}
function closeEvidence(restoreFocus = true, immediate = false) {
  const overlay = document.getElementById('evidence-overlay');
  if (!overlay || overlay.hidden) return false;
  const wasOpen = evidenceOpen;
  evidenceOpen = false;
  overlay.classList.remove('is-open');
  document.getElementById('evidence-drawer').inert = true;
  document.getElementById('btn-evidence').setAttribute('aria-expanded', 'false');
  if (evidenceCloseTimer) clearTimeout(evidenceCloseTimer);
  const hide = () => { overlay.hidden = true; evidenceCloseTimer = null; };
  if (immediate || prefersReducedMotion()) hide();
  else evidenceCloseTimer = setTimeout(hide, 240);
  if (wasOpen && restoreFocus) restoreHudFocus(evidenceReturnFocus);
  evidenceReturnFocus = null;
  return wasOpen;
}

function renderClueFeed() {
  const list = document.getElementById('clue-feed-list');
  const count = document.getElementById('clue-feed-count');
  if (!list) return;
  const animateClues = window.GameMotion?.capture(list, '.clue-feed-item');
  const clues = G.clueEvents.slice(-100);
  syncEvidenceIndicator();
  if (count) {
    count.textContent = String(clues.length);
    count.setAttribute('aria-label', `${clues.length} clue${clues.length === 1 ? '' : 's'}`);
  }
  if (!clues.length) {
    list.innerHTML = '<p class="clue-feed-empty">No evidence collected</p>';
    window.Expedition?.log([]);
    return;
  }
  list.innerHTML = clues.map(clue => `
    <div class="clue-feed-item" data-type="${esc(clue.type)}" data-motion-key="${esc(clue.type + ':' + clue.t + ':' + clue.text)}">
      <span class="clue-feed-icon" aria-hidden="true">${icon(EVENT_ICONS[clue.type] || 'inspect', 12)}</span>
      <span class="clue-feed-copy">${esc(clue.text)}</span>
      ${clue.t === null ? '' : `<time class="clue-feed-time">${formatEventTime(clue.t)}</time>`}
    </div>`).join('');
  list.scrollTop = list.scrollHeight;
  window.Expedition?.log(clues);
  animateClues?.();
}

function renderTruthTimeline(events, players = G.players) {
  window.Incident?.releaseReplay();
  const list = document.getElementById('truth-timeline-list');
  if (!list) return;
  const timeline = Array.isArray(events)
    ? events.filter(event => event && typeof event.text === 'string').slice(-250)
    : [];
  if (!timeline.length) {
    window.Orbit?.timeline(list, timeline, players);
    list.innerHTML = '<li class="truth-timeline-empty">No mission events were recorded.</li>';
    return;
  }
  list.innerHTML = timeline.map(event => `
    <li class="truth-timeline-item" data-type="${esc(event.type || 'evidence')}">
      <button type="button" class="log-entry"><time class="truth-timeline-time">${formatEventTime(event.t)}</time>
      <span class="truth-timeline-marker" aria-hidden="true">${icon(EVENT_ICONS[event.type] || 'inspect', 12)}</span>
      <span class="truth-timeline-text">${esc(event.text)}</span></button>
    </li>`).join('');
  window.Orbit?.timeline(list, timeline, players);
}

