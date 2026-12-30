// Clue feed, automatic Evidence drawer categorization, and truth timeline rendering.
const EVENT_ICONS = {
  task: 'tasks', kill: 'skull', report: 'report', meeting: 'bell', vote: 'ballot',
  sabotage: 'sabotage', cleanup: 'clean', camera: 'camera', start: 'gamepad',
  vent: 'vent', inspect: 'inspect', protect: 'protect', save: 'protect', evidence: 'report',
  move: 'move', exit: 'exit', beacon: 'beacon', claim: 'claim',
  contaminate: 'radioactive', purge: 'clean', spoof: 'warning',
};

const EVIDENCE_KEY_TYPES = new Set([
  'kill', 'report', 'camera', 'inspect', 'vent', 'cleanup',
  'contaminate', 'purge', 'spoof', 'sabotage', 'protect', 'save', 'beacon', 'claim',
]);
const EVIDENCE_PRIVATE_TYPES = new Set(['camera', 'inspect', 'cleanup', 'protect', 'save']);
const EVIDENCE_ALERT_TYPES = new Set(['kill', 'report', 'vent', 'contaminate', 'spoof', 'sabotage', 'beacon']);
const EVIDENCE_KIND_LABELS = {
  task: 'Task', kill: 'Elimination', report: 'Body report', meeting: 'Meeting', vote: 'Vote',
  sabotage: 'Sabotage', cleanup: 'Cleanup', camera: 'Camera', start: 'Round start',
  vent: 'Vent', inspect: 'Inspect', protect: 'Protect', save: 'Save', evidence: 'Evidence',
  move: 'Transit', exit: 'Departure', beacon: 'Signal', claim: 'Claim',
  contaminate: 'Contamination', purge: 'Purge', spoof: 'Anomaly',
};

let evidenceOpen = false;
let evidenceCloseTimer = null;
let evidenceReturnFocus = null;
let evidenceSeenKey = '';
let evidenceFilter = 'all';
let evidenceLastRoom = '';
let evidenceTabsBound = false;
const expandedClueKeys = new Set();

function formatEventTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function clueMeta(type) {
  if (EVIDENCE_PRIVATE_TYPES.has(type)) {
    return { badge: 'Private', badgeClass: 'is-private', source: 'Private sensor — visible only to you', tier: 'private' };
  }
  if (type === 'claim') {
    return { badge: 'Claim', badgeClass: 'is-claim', source: 'Crew statement — unverified', tier: 'claim' };
  }
  if (EVIDENCE_ALERT_TYPES.has(type)) {
    return { badge: 'Alert', badgeClass: 'is-alert', source: 'Station alert — recorded event', tier: 'alert' };
  }
  if (type === 'purge') {
    return { badge: 'Alert', badgeClass: 'is-alert', source: 'Containment log — recorded purge', tier: 'alert' };
  }
  return { badge: '', badgeClass: '', source: 'Room log — observed locally', tier: 'routine' };
}

function clueKindLabel(type) {
  return EVIDENCE_KIND_LABELS[type] || String(type || 'Observation').replaceAll('_', ' ');
}

function addClueEvent(type, text, elapsed, room = null) {
  const clue = { room, type: type || 'evidence', text: String(text || 'Unknown clue'), t: Number.isFinite(Number(elapsed)) ? Number(elapsed) : null };
  const previous = G.clueEvents[G.clueEvents.length - 1];
  if (previous && previous.type === clue.type && previous.text === clue.text && previous.t === clue.t && previous.room === clue.room) return;
  G.clueEvents.push(clue);
  if (G.clueEvents.length > 100) G.clueEvents.shift();
  renderClueFeed(); saveGameState();
}

function getMeetingBriefClues() {
  const clues = Array.isArray(G.clueEvents) ? G.clueEvents : [];
  const seen = new Set();
  const dedupeLatest = (items, limit) => {
    const out = [];
    for (let i = items.length - 1; i >= 0 && out.length < limit; i--) {
      const c = items[i];
      if (!c || typeof c.text !== 'string') continue;
      const sig = `${c.type}|${c.room || ''}|${c.text}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(c);
    }
    return out;
  };
  const keyClues = dedupeLatest(clues.filter(c => EVIDENCE_KEY_TYPES.has(c.type)), 8);
  if (keyClues.length) return keyClues;
  return dedupeLatest(clues, 6);
}
window.getMeetingBriefClues = getMeetingBriefClues;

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

function setEvidenceFilter(next, focusTab = false) {
  if (!['all', 'key', 'here'].includes(next)) return;
  evidenceFilter = next;
  const bar = document.getElementById('clue-feed-tabs');
  if (bar) {
    bar.querySelectorAll('[role="tab"]').forEach(tab => {
      const active = tab.dataset.filter === evidenceFilter;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focusTab) tab.focus({ preventScroll: true });
    });
  }
  renderClueFeed();
  const list = document.getElementById('clue-feed-list');
  if (list) list.scrollTop = 0;
}

function bindEvidenceTabs() {
  if (evidenceTabsBound) return;
  const bar = document.getElementById('clue-feed-tabs');
  if (!bar) return;
  evidenceTabsBound = true;
  const tabs = () => Array.from(bar.querySelectorAll('[role="tab"]'));
  bar.addEventListener('click', event => {
    const tab = event.target.closest?.('[role="tab"]');
    if (tab?.dataset.filter) setEvidenceFilter(tab.dataset.filter);
  });
  bar.addEventListener('keydown', event => {
    const list = tabs();
    const index = list.indexOf(document.activeElement);
    if (index < 0) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % list.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + list.length) % list.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = list.length - 1;
    if (next < 0) return;
    event.preventDefault();
    setEvidenceFilter(list[next].dataset.filter, true);
  });
}

function resetEvidenceViewState() {
  evidenceFilter = 'all';
  expandedClueKeys.clear();
  evidenceLastRoom = '';
  const bar = document.getElementById('clue-feed-tabs');
  if (bar) {
    bar.querySelectorAll('[role="tab"]').forEach(tab => {
      const active = tab.dataset.filter === 'all';
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
  }
}
window.resetEvidenceViewState = resetEvidenceViewState;

function focusEvidenceRoom(roomName) {
  if (!roomName || !Object.hasOwn(G.map?.adjacency || {}, roomName)) return;
  closeEvidence(false, true);
  window.RoomExplorer?.close?.(false);
  const cell = Array.from(document.querySelectorAll('#station-map .room-cell')).find(el => el.dataset.room === roomName);
  if (cell) {
    cell.tabIndex = -1;
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function toggleEvidence() {
  if (evidenceOpen) { closeEvidence(); return; }
  if (!document.getElementById('screen-game')?.classList.contains('active')) return;
  const overlay = document.getElementById('evidence-overlay');
  const drawer = document.getElementById('evidence-drawer');
  if (!overlay || !drawer) return;
  bindEvidenceTabs();
  if (evidenceCloseTimer) clearTimeout(evidenceCloseTimer);
  evidenceCloseTimer = null;
  evidenceReturnFocus = document.activeElement;
  if (isMobileGameLayout()) closeGamePanel(false);
  setChatOpen(false, false); closeSabotagePanel(false);
  evidenceOpen = true;
  overlay.hidden = false;
  drawer.inert = false;
  document.getElementById('btn-evidence').setAttribute('aria-expanded', 'true');
  renderClueFeed();
  syncEvidenceIndicator();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!evidenceOpen) return;
    overlay.classList.add('is-open');
    const list = document.getElementById('clue-feed-list');
    if (list) list.scrollTop = 0;
    document.getElementById('btn-close-evidence')?.focus({ preventScroll: true });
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

function buildClueSummary(clues) {
  if (!clues.length) return 'Waiting for station observations';
  const keyCount = clues.filter(c => EVIDENCE_KEY_TYPES.has(c.type)).length;
  const latest = clues[clues.length - 1];
  const latestLabel = latest.room || clueKindLabel(latest.type);
  const latestTime = latest.t === null ? '' : ` (${formatEventTime(latest.t)})`;
  return `${keyCount} key clue${keyCount === 1 ? '' : 's'} · Latest: ${latestLabel}${latestTime}`;
}

function renderClueFeed() {
  const list = document.getElementById('clue-feed-list');
  const count = document.getElementById('clue-feed-count');
  const summary = document.getElementById('clue-feed-summary');
  if (!list) return;
  bindEvidenceTabs();
  const prevScroll = list.scrollTop;
  const animateClues = window.GameMotion?.capture(list, '.clue-feed-item');
  const clues = G.clueEvents.slice(-100);
  evidenceLastRoom = G.currentRoom || '';
  syncEvidenceIndicator();

  if (summary) summary.textContent = buildClueSummary(clues);

  const occurrences = new Map();
  const indexed = clues.map((clue, idx) => {
    const baseKey = `${clue.type}|${clue.t === null ? 'na' : clue.t}|${clue.room || ''}|${clue.text}`;
    const occ = (occurrences.get(baseKey) || 0) + 1;
    occurrences.set(baseKey, occ);
    return { clue, idx, key: `${baseKey}#${occ}` };
  });

  // Always newest-first automatically — zero sort buttons.
  const ordered = indexed.reverse();
  const filtered = ordered.filter(({ clue }) => {
    if (evidenceFilter === 'key') return EVIDENCE_KEY_TYPES.has(clue.type);
    if (evidenceFilter === 'here') return Boolean(evidenceLastRoom && clue.room === evidenceLastRoom);
    return true;
  });

  if (count) {
    count.textContent = String(filtered.length);
    count.setAttribute('aria-label', `${filtered.length} clue${filtered.length === 1 ? '' : 's'}`);
  }

  if (!clues.length) {
    list.innerHTML = '<p class="clue-feed-empty">No evidence collected</p>';
    window.Expedition?.log([]);
    return;
  }
  if (!filtered.length) {
    const emptyText = evidenceFilter === 'key'
      ? 'No key clues yet — routine logs stay under All'
      : `No observations in ${evidenceLastRoom || 'this room'}`;
    list.innerHTML = `<p class="clue-feed-empty">${esc(emptyText)}</p>`;
    window.Expedition?.log(clues);
    return;
  }

  list.replaceChildren();
  const adj = G.map?.adjacency || {};
  for (const { clue, idx, key } of filtered) {
    const meta = clueMeta(clue.type);
    const expanded = expandedClueKeys.has(key);
    const detailId = `clue-detail-${idx}`;
    const row = document.createElement('div');
    row.className = `clue-feed-item is-tier-${meta.tier}`;
    row.dataset.type = clue.type;
    row.dataset.room = clue.room || '';
    row.dataset.motionKey = key;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'clue-feed-toggle';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-controls', detailId);

    const iconEl = document.createElement('span');
    iconEl.className = 'clue-feed-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.innerHTML = icon(EVENT_ICONS[clue.type] || 'inspect', 14);

    const copy = document.createElement('span');
    copy.className = 'clue-feed-copy';
    copy.dir = 'auto';
    if (meta.badge) {
      const badge = document.createElement('span');
      badge.className = `clue-feed-badge ${meta.badgeClass}`;
      badge.textContent = meta.badge;
      copy.append(badge);
    }
    const textNode = document.createElement('span');
    textNode.className = 'clue-feed-text';
    textNode.textContent = clue.text;
    copy.append(textNode);

    toggle.append(iconEl, copy);
    if (clue.t !== null) {
      const time = document.createElement('time');
      time.className = 'clue-feed-time';
      time.textContent = formatEventTime(clue.t);
      toggle.append(time);
    }

    const detail = document.createElement('div');
    detail.className = 'clue-feed-detail';
    detail.id = detailId;
    detail.hidden = !expanded;

    const dl = document.createElement('dl');
    dl.className = 'clue-detail-grid';
    const fields = [
      ['Source', meta.source],
      ['Location', clue.room ? clue.room : 'Station-wide'],
      ['Time', clue.t === null ? 'Not recorded' : formatEventTime(clue.t)],
      ['Kind', clueKindLabel(clue.type)],
    ];
    for (const [label, value] of fields) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      dl.append(dt, dd);
    }
    detail.append(dl);

    if (clue.room && Object.hasOwn(adj, clue.room)) {
      const focusBtn = document.createElement('button');
      focusBtn.type = 'button';
      focusBtn.className = 'btn btn-sm clue-focus-map';
      focusBtn.textContent = 'Focus on map';
      focusBtn.addEventListener('click', () => focusEvidenceRoom(clue.room));
      detail.append(focusBtn);
    }

    toggle.addEventListener('click', () => {
      const next = detail.hidden;
      detail.hidden = !next;
      toggle.setAttribute('aria-expanded', String(next));
      if (next) expandedClueKeys.add(key);
      else expandedClueKeys.delete(key);
    });

    row.append(toggle, detail);
    list.append(row);
  }
  list.scrollTop = prevScroll;
  window.Expedition?.log(clues);
  animateClues?.();
}

window.addEventListener('station-rendered', () => {
  if (evidenceOpen && evidenceFilter === 'here' && (G.currentRoom || '') !== evidenceLastRoom) {
    renderClueFeed();
  }
});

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
