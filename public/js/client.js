const socket = io();

const G = {
  playerId: null, playerName: null, roomId: null,
  role: null, variant: null, isAlive: true, isHost: false,
  currentRoom: 'Lab', tasks: [], completedTasks: [], players: [],
  doors: {}, activeSabotage: null,
  taskProgress: { total: 0, completed: 0, percent: 0 },
  visibleBodies: [], killCooldown: 0, killCooldownMax: 45,
  killCooldownTimer: null, reactorCountdownInterval: null,
  meetingTimer: null, votingTimer: null, hasVoted: false,
  votePending: false, votedFor: null, votingPlayers: [], resultsTimer: null,
  teammates: [], phase: 'lobby', map: null,
  medicUsed: false, detectiveUsed: false, janitorUsed: false,
  cameraCooldown: 0, cameraCooldownTimer: null,
  pendingTaskId: null, activeTaskId: null, activeTaskProgress: 0,
  taskStartTimer: null, taskCompletionPending: false, taskCancelPending: false,
  clueEvents: [], bodyDecayTimers: {},
};

let _screenFadeTimer = null;
let chatUnreadCount = 0;
let pendingChatMessage = null;
let pendingChatTimer = null;
const CHAT_DELIVERY_TIMEOUT_MS = 5000;

function isCrewChatAvailable() {
  return Boolean(
    socket.connected &&
    G.roomId &&
    G.playerId &&
    (G.phase === 'gameplay' || G.phase === 'meeting' || G.phase === 'voting') &&
    !(G.isAlive && G.activeSabotage?.type === 'comms')
  );
}

function updateChatConnectionState() {
  const input = document.getElementById('chat-input');
  const send = document.getElementById('chat-send');
  const status = document.getElementById('chat-link-status');
  if (!input || !send || !status) return;

  const sessionReady = Boolean(G.roomId && G.playerId && (G.phase === 'gameplay' || G.phase === 'meeting' || G.phase === 'voting'));
  const commsDown = G.isAlive && G.activeSabotage?.type === 'comms';
  const available = isCrewChatAvailable();
  const hasText = input.value.trim().length > 0;

  input.disabled = !available;
  send.disabled = !available || !hasText || Boolean(pendingChatMessage);
  send.classList.toggle('is-sending', Boolean(pendingChatMessage));
  send.setAttribute('aria-busy', String(Boolean(pendingChatMessage)));

  if (!socket.connected) {
    status.textContent = 'Reconnecting';
    status.dataset.state = 'offline';
    input.placeholder = 'Reconnecting to crew channel...';
  } else if (!sessionReady) {
    status.textContent = 'Standby';
    status.dataset.state = 'standby';
    input.placeholder = 'Crew channel opens with the round';
  } else if (commsDown) {
    status.textContent = 'Disrupted';
    status.dataset.state = 'blocked';
    input.placeholder = 'Communications are disrupted';
  } else if (pendingChatMessage) {
    status.textContent = 'Transmitting';
    status.dataset.state = 'sending';
    input.placeholder = 'Sending secure transmission...';
  } else {
    status.textContent = 'Link live';
    status.dataset.state = 'live';
    input.placeholder = 'Send a secure transmission...';
  }
}

function makeChatMessageId() {
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clearPendingChatMessage() {
  if (pendingChatTimer) clearTimeout(pendingChatTimer);
  pendingChatTimer = null;
  pendingChatMessage = null;
  updateChatConnectionState();
}

function findChatMessageElements(clientMessageId) {
  if (!clientMessageId) return [];
  return [...document.querySelectorAll('[data-client-message-id]')]
    .filter((element) => element.dataset.clientMessageId === clientMessageId);
}

function markChatMessageDelivered(clientMessageId) {
  findChatMessageElements(clientMessageId).forEach((element) => element.classList.remove('is-pending'));
}

function removePendingChatMessage(clientMessageId) {
  findChatMessageElements(clientMessageId).forEach((element) => element.remove());
}

function restorePendingChatMessage(message) {
  const input = document.getElementById('chat-input');
  if (input && !input.value.trim()) input.value = message;
  clearPendingChatMessage();
  updateChatCounter(input, 'chat-char-count');
  input?.focus();
}

function failPendingChatMessage(data) {
  if (!pendingChatMessage || data?.context !== 'chat') return;
  if (data.clientMessageId && data.clientMessageId !== pendingChatMessage.id) return;
  const { id, message } = pendingChatMessage;
  removePendingChatMessage(id);
  restorePendingChatMessage(message);
}

function syncChatBadge() {
  const badge = document.getElementById('chat-badge');
  if (!badge) return;
  const hasUnread = chatUnreadCount > 0;
  badge.hidden = !hasUnread;
  badge.textContent = hasUnread ? (chatUnreadCount > 99 ? '99+' : String(chatUnreadCount)) : '';
}

function markChatUnread(data) {
  const panel = document.getElementById('chat-panel');
  if (!panel || data.playerId === G.playerId || !panel.classList.contains('hidden')) return;
  chatUnreadCount = Math.min(100, chatUnreadCount + 1);
  syncChatBadge();
}

function dockAudioControls(docked) {
  const controls = document.getElementById('audio-controls');
  if (!controls) return;
  if (docked) {
    const hudRight = document.querySelector('#screen-game .hud-right');
    if (hudRight && controls.parentElement !== hudRight) {
      hudRight.insertBefore(controls, hudRight.firstChild);
      controls.classList.add('audio-controls--docked');
    }
  } else {
    const home = document.getElementById('audio-controls-home');
    if (home && controls.parentElement !== home.parentElement) {
      home.after(controls);
      controls.classList.remove('audio-controls--docked');
    }
  }
}
window.dockAudioControls = dockAudioControls;

function showScreen(id) {
  const target = document.getElementById(id);
  if (!target) return;
  if (_screenFadeTimer) { clearTimeout(_screenFadeTimer); _screenFadeTimer = null; }
  const current = document.querySelector('.screen.active');
  if (current && current !== target) {
    current.classList.add('fade-out');
    const fadeMs = prefersReducedMotion() ? 0 : 260;
    _screenFadeTimer = setTimeout(() => {
      if (current !== target) current.classList.remove('active', 'fade-out');
    }, fadeMs);
  }
  document.querySelectorAll('.screen').forEach(s => {
    if (s !== current && s !== target) s.classList.remove('active', 'fade-out');
  });
  target.classList.remove('fade-out');
  target.classList.add('active');
  document.body.classList.toggle('game-active', id === 'screen-game');
  dockAudioControls(id === 'screen-game');
  if (id !== 'screen-results' && G.resultsTimer) {
    clearInterval(G.resultsTimer);
    G.resultsTimer = null;
  }
  if (id !== 'screen-game') {
    closeActionPicker(false);
    closeMinigame(false);
    closeSabotagePanel(false);
    closeGamePanel(false);
    setChatOpen(false);
  }
}

function toast(msg, type = 'info', dur = 3500) {
  const c = document.getElementById('toast-container');
  if (!c) return;
  const toastIcons = { success: 'check', error: 'cross', warning: 'warning', info: 'inspect' };
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const iconEl = document.createElement('span');
  iconEl.className = 'toast-icon';
  iconEl.innerHTML = icon(toastIcons[type] || toastIcons.info, 16);
  const messageEl = document.createElement('span');
  messageEl.className = 'toast-msg';
  messageEl.textContent = String(msg ?? '');
  const bar = document.createElement('div');
  bar.className = 'toast-bar';
  const barFill = document.createElement('div');
  barFill.className = 'toast-bar-fill';
  barFill.style.animationDuration = `${Math.max(0, Number(dur) || 0)}ms`;
  bar.appendChild(barFill);
  t.append(iconEl, messageEl, bar);
  c.appendChild(t);
  t.addEventListener('mouseenter', () => { t.style.animationPlayState = 'paused'; t.querySelector('.toast-bar-fill').style.animationPlayState = 'paused'; });
  t.addEventListener('mouseleave', () => { t.style.animationPlayState = 'running'; t.querySelector('.toast-bar-fill').style.animationPlayState = 'running'; });
  setTimeout(() => { t.style.animation = 'toast-out 0.35s cubic-bezier(0.4,0,1,1) forwards'; setTimeout(() => t.remove(), 360); }, dur);
}

function esc(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }
function shuffleArr(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sfx(name) {
  if (window.ParasiteAudio?.sfx?.[name]) window.ParasiteAudio.sfx[name]();
}

/* Audio controls (mute / volume) */
function syncMuteIcons() {
  const muted = window.ParasiteAudio ? window.ParasiteAudio.isMuted() : false;
  const on = document.getElementById('icon-mute-on');
  const off = document.getElementById('icon-mute-off');
  if (on) on.classList.toggle('is-visible', muted);
  if (off) off.classList.toggle('is-visible', !muted);
  const btn = document.getElementById('btn-mute');
  if (btn) {
    btn.classList.toggle('muted', muted);
    btn.setAttribute('aria-pressed', String(muted));
    btn.setAttribute('aria-label', muted ? 'Sound muted. Activate to unmute (M)' : 'Sound on. Activate to mute (M)');
    btn.title = muted ? 'Unmute (M)' : 'Mute (M)';
  }
}
function syncVolumeUI() {
  if (!window.ParasiteAudio) return;
  const rawVolume = Number(window.ParasiteAudio.getVolume());
  const vol = Number.isFinite(rawVolume) ? Math.max(0, Math.min(1, rawVolume)) : 0;
  const fill = document.getElementById('volume-fill');
  const track = document.getElementById('volume-track');
  if (fill) fill.style.width = (vol * 100) + '%';
  if (track) {
    const percent = Math.round(vol * 100);
    track.setAttribute('aria-valuenow', String(percent));
    track.setAttribute('aria-valuetext', `Volume ${percent}%`);
  }
}
function setVolumeFromUI(v) {
  if (!window.ParasiteAudio) return;
  const volume = Number(v);
  if (!Number.isFinite(volume)) return;
  const clampedVolume = Math.max(0, Math.min(1, volume));
  window.ParasiteAudio.setVolume(clampedVolume);
  if (clampedVolume > 0 && window.ParasiteAudio.isMuted()) window.ParasiteAudio.setMuted(false);
  syncMuteIcons();
  syncVolumeUI();
  syncReactorAudioLoop();
}
function toggleMute() {
  if (!window.ParasiteAudio) return;
  const muted = !window.ParasiteAudio.isMuted();
  window.ParasiteAudio.setMuted(muted);
  syncMuteIcons();
  syncReactorAudioLoop();
  toast(muted ? 'Sound muted' : 'Sound on', 'info', 1500);
}

function syncReactorAudioLoop() {
  const reactorAudio = window.ParasiteAudio?.sfx;
  if (!reactorAudio) return;
  if (G.phase === 'gameplay' && G.activeSabotage?.type === 'reactor') reactorAudio.startReactorLoop?.();
  else reactorAudio.stopReactorLoop?.();
}

/* Reduced motion / reduced audio friendly behavior */
function prefersReducedMotion() {
  return window.ParasiteAudio ? window.ParasiteAudio.prefersReducedMotion() : false;
}
function syncReducedAudioUI() {
  if (!window.ParasiteAudio) return;
  const on = window.ParasiteAudio.isReducedAudio();
  const btn = document.getElementById('btn-reduced-audio');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Reduced audio effects enabled. Activate to disable' : 'Reduced audio effects disabled. Activate to enable');
    btn.title = on ? 'Reduced Audio: On' : 'Reduced Audio: Off';
  }
}
function toggleReducedAudio() {
  if (!window.ParasiteAudio) return;
  const next = !window.ParasiteAudio.isReducedAudio();
  window.ParasiteAudio.setReducedAudio(next);
  syncReducedAudioUI();
  syncReactorAudioLoop();
  toast(next ? 'Reduced audio effects on' : 'Reduced audio effects off', 'info', 1500);
}
function toggleAudioSettingsPanel(force) {
  const panel = document.getElementById('audio-settings-panel');
  const btn = document.getElementById('btn-audio-settings');
  if (!panel || !btn) return;
  const willOpen = typeof force === 'boolean' ? force : panel.hasAttribute('hidden');
  if (willOpen) {
    panel.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onAudioSettingsOutsideClick, true);
    document.addEventListener('keydown', onAudioSettingsKeydown, true);
  } else {
    panel.setAttribute('hidden', '');
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onAudioSettingsOutsideClick, true);
    document.removeEventListener('keydown', onAudioSettingsKeydown, true);
  }
}
function onAudioSettingsOutsideClick(e) {
  const wrap = document.querySelector('.audio-settings-wrap');
  if (wrap && !wrap.contains(e.target)) toggleAudioSettingsPanel(false);
}
function onAudioSettingsKeydown(e) {
  if (e.key === 'Escape') {
    toggleAudioSettingsPanel(false);
    document.getElementById('btn-audio-settings')?.focus();
  }
}
window.toggleAudioSettingsPanel = toggleAudioSettingsPanel;
window.toggleMute = toggleMute;
window.toggleReducedAudio = toggleReducedAudio;
window.prefersReducedMotion = prefersReducedMotion;
window.syncMuteIcons = syncMuteIcons;
window.syncReducedAudioUI = syncReducedAudioUI;
window.setVolumeFromUI = setVolumeFromUI;
window.syncVolumeUI = syncVolumeUI;

const COLORS = ['#e74c3c','#3498db','#2ecc71','#f39c12','#9b59b6','#1abc9c','#e67e22','#e91e63','#00bcd4','#cddc39'];
function playerColor(idx) { return COLORS[Math.abs(idx) % COLORS.length]; }
function playerColorById(id) {
  const i = G.players.findIndex(p => p.id === id);
  return playerColor(i >= 0 ? i : 0);
}

function createRoom() {
  const name = document.getElementById('create-name')?.value.trim();
  if (!name) { toast('Enter your name first', 'error'); return; }
  sfx('click');
  const settings = {};
  const parasites = document.getElementById('create-parasites')?.value;
  if (parasites !== undefined && parasites !== '' && parasites !== 'auto') settings.parasiteCount = parseInt(parasites, 10);
  const tasks = document.getElementById('create-tasks')?.value;
  if (tasks !== undefined && tasks !== '') settings.taskCount = parseInt(tasks, 10);
  const variants = document.getElementById('create-variants')?.checked;
  if (variants !== undefined) settings.enableRoleVariants = variants;
  const anon = document.getElementById('create-anon')?.checked;
  if (anon !== undefined) settings.anonymousVoting = anon;
  const mapId = document.getElementById('create-map')?.value;
  if (mapId !== undefined && mapId !== '') settings.mapId = mapId;
  socket.emit('create_room', { playerName: name, settings });
}

function joinRoom() {
  const code = document.getElementById('join-code')?.value.trim().toUpperCase();
  const name = document.getElementById('join-name')?.value.trim();
  if (!code || code.length !== 6) { toast('Enter a 6-character room code', 'error'); return; }
  if (!name) { toast('Enter your name first', 'error'); return; }
  sfx('click');
  socket.emit('join_room', { roomId: code, playerName: name });
}

function copyRoomCode() {
  const code = document.getElementById('lobby-room-code')?.textContent;
  if (code) navigator.clipboard?.writeText(code).then(() => toast(`Code ${code} copied!`, 'success'));
  sfx('click');
}

function toggleAdvancedCreate() {
  const panel = document.getElementById('advanced-create');
  const btn = document.getElementById('btn-advanced-create');
  if (!panel || !btn) return;
  const opening = !panel.classList.contains('visible');
  if (opening) {
    panel.classList.remove('hidden');
    panel.style.animation = 'none';
    panel.offsetHeight;
    panel.style.animation = '';
    panel.classList.add('visible');
  } else {
    panel.style.animation = 'advanced-slide-out 0.3s ease forwards';
    panel.addEventListener('animationend', () => {
      panel.classList.add('hidden');
      panel.classList.remove('visible');
      panel.style.animation = '';
    }, { once: true });
  }
  btn.textContent = opening ? 'Hide' : 'Show';
  btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
  sfx('toggle');
}
window.toggleAdvancedCreate = toggleAdvancedCreate;

socket.on('room_created', (data) => {
  G.playerId   = data.playerId;
  G.playerName = data.playerName || document.getElementById('create-name')?.value.trim();
  G.roomId     = data.roomId;
  G.isHost     = true;
  G.players    = data.players || [];
  saveSession();
  saveGameState();
  const el = document.getElementById('lobby-room-code');
  if (el) el.textContent = data.roomId;
  showScreen('screen-lobby');
  updateLobbyControls();
  renderLobby();
  toast(`Room ${data.roomId} created!`, 'success');
});

socket.on('room_joined', (data) => {
  G.playerId   = data.playerId;
  G.playerName = data.playerName || document.getElementById('join-name')?.value.trim();
  G.roomId     = data.roomId;
  G.isHost     = false;
  G.players    = data.players || [];
  saveSession();
  saveGameState();
  const el = document.getElementById('lobby-room-code');
  if (el) el.textContent = data.roomId;
  showScreen('screen-lobby');
  updateLobbyControls();
  renderLobby();
  toast(`Joined room ${data.roomId}`, 'success');
});

socket.on('player_joined', (data) => {
  G.players = data.players || G.players;
  renderLobby();
  sfx('notify');
});

function refreshRosterUI(data) {
  if (Array.isArray(data?.players)) G.players = data.players;
  if (data?.hostId) {
    const wasHost = G.isHost;
    G.isHost = data.hostId === G.playerId;
    if (G.isHost && !wasHost) toast('You are now the host', 'info');
  }

  if (G.phase === 'lobby') {
    updateLobbyControls();
    renderLobby();
  } else if (G.phase === 'gameplay') {
    renderStationMap();
    updateHUD();
    updatePlayersPanel();
    renderActionBar();
    renderMeetingPreview();
    saveGameState();
  } else if (G.phase === 'meeting') {
    renderMeetingPreview();
  }
}

socket.on('player_disconnected', (data) => {
  refreshRosterUI(data);
  toast(`${data.playerName} ${data.reconnecting ? 'is reconnecting' : 'disconnected'}`, 'warning');
});

socket.on('player_reconnected', (data) => {
  refreshRosterUI(data);
  if (data.playerId !== G.playerId) toast(`${data.playerName} reconnected`, 'success');
});

socket.on('player_left', (data) => {
  refreshRosterUI(data);
  if (data.playerId !== G.playerId) {
    toast(`${data.playerName} ${data.reason === 'exit' ? 'exited the mission' : 'left the room'}`, 'info');
  }
});

socket.on('left_room', () => {
  resetClientSession();
  showScreen('screen-landing');
  toast('You left the room', 'info');
});

let _exitLobbyPending = false;
function exitLobby() {
  const btn = document.getElementById('btn-exit-lobby');
  if (_exitLobbyPending) return;
  if (!G.roomId) { showScreen('screen-landing'); return; }
  _exitLobbyPending = true;
  if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
  socket.emit('leave_room', { roomId: G.roomId });
  // Safety fallback in case the server/socket doesn't respond in time —
  // still leaves the player in a usable state locally.
  setTimeout(() => {
    if (!_exitLobbyPending) return;
    _exitLobbyPending = false;
    if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); }
    if (document.getElementById('screen-lobby')?.classList.contains('active')) {
      resetClientSession();
      showScreen('screen-landing');
      toast('Left the room', 'info');
    }
  }, 2500);
}
window.exitLobby = exitLobby;
socket.on('left_room', () => { _exitLobbyPending = false; });
socket.on('error', () => { _exitLobbyPending = false; const btn = document.getElementById('btn-exit-lobby'); if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); } });

let _gameExitPending = false;
let _gameExitTimer = null;
let _gameExitReturnFocus = null;

function setGameExitPending(pending) {
  const confirm = document.getElementById('btn-confirm-game-exit');
  const cancel = document.getElementById('btn-cancel-game-exit');
  const trigger = document.getElementById('btn-exit-game');
  if (confirm) {
    confirm.disabled = pending;
    confirm.classList.toggle('is-loading', pending);
    confirm.querySelector('span')?.replaceChildren(document.createTextNode(pending ? 'Exiting...' : 'Exit mission'));
  }
  if (cancel) cancel.disabled = pending;
  if (trigger) trigger.disabled = pending;
}

function closeGameExitDialog(force = false, restoreFocus = true) {
  if (_gameExitPending && !force) return false;
  const dialog = document.getElementById('game-exit-dialog');
  if (!dialog || dialog.classList.contains('hidden')) return false;
  dialog.classList.add('hidden');
  dialog.setAttribute('aria-hidden', 'true');
  if (restoreFocus && _gameExitReturnFocus?.isConnected) _gameExitReturnFocus.focus();
  _gameExitReturnFocus = null;
  return true;
}

function requestGameExit() {
  if (_gameExitPending) return;
  if (!G.roomId || G.phase !== 'gameplay') {
    toast('Exit is available during an active mission', 'warning');
    return;
  }
  if (!socket.connected) {
    toast('Reconnect before exiting the mission', 'warning');
    return;
  }

  const dialog = document.getElementById('game-exit-dialog');
  if (!dialog) return;
  _gameExitReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setChatOpen(false);
  closeGamePanel(false);
  closeSabotagePanel(false);
  dialog.classList.remove('hidden');
  dialog.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => document.getElementById('btn-cancel-game-exit')?.focus());
}

function exitGame() {
  if (_gameExitPending || !G.roomId || !G.playerId) return;
  _gameExitPending = true;
  setGameExitPending(true);
  socket.emit('exit_game', { roomId: G.roomId, playerId: G.playerId });
  _gameExitTimer = setTimeout(() => {
    if (!_gameExitPending) return;
    _gameExitPending = false;
    setGameExitPending(false);
    toast('Exit confirmation timed out. Your mission is still active.', 'error');
  }, 5000);
}

function completeGameExit() {
  if (_gameExitTimer) clearTimeout(_gameExitTimer);
  _gameExitTimer = null;
  _gameExitPending = false;
  setGameExitPending(false);
  closeGameExitDialog(true, false);
  resetClientSession();
  showScreen('screen-landing');
  toast('You exited the mission', 'info');
}

window.requestGameExit = requestGameExit;
window.closeGameExitDialog = closeGameExitDialog;
window.exitGame = exitGame;

socket.on('left_game', completeGameExit);

socket.on('room_settings_updated', () => {});

function updateLobbyControls() {
  document.getElementById('host-controls')?.classList.toggle('hidden', !G.isHost);
  document.getElementById('waiting-msg')?.classList.toggle('hidden', G.isHost);
}

function renderLobby() {
  const grid = document.getElementById('lobby-players');
  if (!grid) return;
  grid.innerHTML = G.players.map((p, i) => `
    <div class="player-card">
      <div class="player-avatar" style="background:${playerColor(i)}">${esc(p.name).charAt(0).toUpperCase()}</div>
      <div class="player-card-name">${esc(p.name)}</div>
      ${p.id === G.playerId ? '<div class="player-you-badge">YOU</div>' : ''}
    </div>`).join('');

  const n = G.players.length;
  const hint = document.getElementById('lobby-hint');
  if (hint) hint.textContent = `${n} player${n!==1?'s':''} in lobby`;
  const startHint = document.getElementById('start-hint');
  if (startHint) startHint.textContent = n >= 4
    ? `${n} players ready - start when ready!`
    : `Need at least 4 players (${n}/4)`;
}

function startGame() {
  if (!G.isHost) return toast('Only the host can start the game', 'error');
  if (G.players.length < 4) return toast(`Need at least 4 players (${G.players.length}/4)`, 'error');
  sfx('click');
  socket.emit('start_game', { roomId: G.roomId });
}

socket.on('role_assigned', (data) => {
  resetTaskSession();
  G.role = data.role; G.variant = data.variant || null;
  G.tasks = data.tasks || []; G.completedTasks = [];
  G.teammates = data.parasiteIds || [];
  G.medicUsed = false; G.detectiveUsed = false; G.janitorUsed = false;
  G.cameraCooldown = 0; stopCameraCooldown();
  saveGameState();
  const roleIcon = document.getElementById('role-icon');
  const title = document.getElementById('role-title');
  const desc = document.getElementById('role-desc');
  const teamEl = document.getElementById('role-teammates');
  const tipsEl = document.getElementById('role-tips');
  const VDESCS = {
    medic:    'You can protect one player from being killed - once per game.',
    engineer: 'You fix sabotages twice as fast.',
    detective:'You can inspect one room\'s recent visitors - once per game.',
    alpha:    'Your kill cooldown is halved.',
    janitor:  'You can clean up dead bodies - once per game.',
  };
  const setTips = (arr) => {
    if (!tipsEl) return;
    tipsEl.innerHTML = arr.map(t => `<span class="role-tip">${t}</span>`).join('');
  };
  if (data.role === 'human') {
    if (roleIcon) roleIcon.innerHTML = icon('human', 40);
    if (title) { title.className = 'role-title role-human glow-green'; title.textContent = G.variant ? `HUMAN - ${G.variant.toUpperCase()}` : 'HUMAN'; }
    if (desc)  desc.textContent  = VDESCS[G.variant] || 'Complete all tasks before the parasites eliminate the crew.';
    const scr = document.getElementById('screen-role');
    if (scr)   scr.style.background = 'radial-gradient(ellipse at center, #0a1a0a, #0a0f1a)';
    if (teamEl) teamEl.innerHTML = '';
    setTips(G.variant === 'detective'
      ? ['Use Inspect in the action bar', 'Find the parasites', 'Vote them out']
      : G.variant === 'medic'
      ? ['Protect once per game', 'Finish tasks', 'Watch your allies']
      : ['Finish tasks', 'Fix sabotages quickly', 'Report & vote out parasites']);
    sfx('roleHuman');
  } else {
    if (roleIcon) roleIcon.innerHTML = icon('parasite', 40);
    if (title) { title.className = 'role-title role-parasite glow-red'; title.textContent = G.variant==='alpha' ? 'ALPHA PARASITE' : G.variant==='janitor' ? 'JANITOR PARASITE' : 'PARASITE'; }
    if (desc)  desc.textContent  = G.variant==='alpha' ? 'Your kill cooldown is halved. Eliminate the crew and avoid detection.' : G.variant==='janitor' ? 'You can clean up dead bodies to hide evidence. Eliminate the crew.' : 'Eliminate the crew and avoid detection. Sabotage systems, create chaos.';
    const scr = document.getElementById('screen-role');
    if (scr)   scr.style.background = 'radial-gradient(ellipse at center, #1a0505, #0a0f1a)';
    if (teamEl && data.parasiteTeam?.length > 0) teamEl.innerHTML = `<p style="color:var(--text3);font-size:13px">Teammates: ${data.parasiteTeam.map(n=>`<strong style="color:var(--red)">${esc(n)}</strong>`).join(', ')}</p>`;
    setTips(G.variant==='janitor'
      ? ['Clean bodies to hide evidence', 'Eliminate isolated targets', 'Fake tasks to blend in']
      : G.variant==='alpha'
      ? ['Halved kill cooldown', 'Sabotage to split the crew', 'Fake tasks to blend in']
      : ['Eliminate isolated targets', 'Sabotage to split the crew', 'Fake tasks to blend in']);
    sfx('roleParasite');
  }
});

socket.on('phase_changed', (data) => {
  G.phase = data.phase;
  if (data.phase === 'role_reveal') {
    showScreen('screen-role');
    startCountdown('role-timer', data.duration || 8000);
  } else if (data.phase === 'gameplay') {
    if (data.map) G.map = data.map;
    G.doors = data.roomState?.doors || {};
    G.activeSabotage = null; G.visibleBodies = [];
    showScreen('screen-game');
    renderStationMap(); updateHUD(); updateTaskPanel();
    updatePlayersPanel(); renderActionBar(); updateTaskBar();
    updateSabotageBanner(); initDeadOverlay(); renderClueFeed();
    toast('Game started! Complete your tasks.', 'info', 4000);
  }
  saveGameState();
  updateChatConnectionState();
});

function startCountdown(elemId, duration) {
  const el = document.getElementById(elemId);
  if (!el) return;
  // Associated SVG ring: convention <elemId>-ring, plus known screen mappings.
  const ringMap = { 'role-timer': 'countdown-ring' };
  const ring = document.getElementById(ringMap[elemId] || (elemId + '-ring'));
  const CIRC = ring ? parseFloat(ring.getAttribute('stroke-dasharray')) || 176 : 0;
  const total = Math.max(1, Math.ceil(duration / 1000));
  const timerKey = elemId === 'meeting-timer' ? 'meetingTimer' : elemId === 'voting-timer' ? 'votingTimer' : null;
  if (timerKey && G[timerKey]) clearInterval(G[timerKey]);
  let t = total;
  el.textContent = t;
  el.classList.remove('urgent');
  if (ring) ring.style.strokeDashoffset = 0;
  const iv = setInterval(() => {
    t = Math.max(0, t - 1);
    el.textContent = t;
    el.classList.toggle('urgent', t > 0 && t <= 5);
    if (ring) ring.style.strokeDashoffset = (CIRC * (1 - (t / total))).toFixed(1);
    if (t <= 0) {
      clearInterval(iv);
      if (timerKey) G[timerKey] = null;
    }
  }, 1000);
  if (timerKey) G[timerKey] = iv;
}

function moveToRoom(room) {
  if (!G.isAlive) { toast("You're dead - ghosts can't move", 'warning'); return; }
  if (G.doors[room]) { toast(`${room} is locked!`, 'error'); sfx('error'); return; }
  if (room === G.currentRoom) return;
  if (G.map?.adjacency && !G.map.adjacency[G.currentRoom]?.includes(room)) {
    toast(`${room} is not adjacent to ${G.currentRoom}`, 'warning'); return;
  }
  sfx('click');
  socket.emit('move_to_room', { roomId: G.roomId, playerId: G.playerId, targetRoom: room });
}

socket.on('move_started',   () => { sfx('moveStart'); showMoveProgress(); });
socket.on('move_completed', () => { hideMoveProgress(); });
socket.on('move_progress_update', (d) => { updateMoveProgress(d && d.progress); });

socket.on('room_moved', (data) => {
  G.currentRoom = data.currentRoom || G.currentRoom;
  const me = G.players.find(p => p.id === G.playerId);
  if (me) me.currentRoom = G.currentRoom;
  renderStationMap(); updateHUD(); updateTaskPanel();
  updatePlayersPanel(); renderActionBar(); checkBodyReporting();
  saveGameState();
});

socket.on('body_discovered_in_room', (data) => {
  if (!G.visibleBodies.find(b => b.bodyId === data.bodyId)) G.visibleBodies.push(data);
  sfx('bodyReport');
  const ds = typeof data.secondsUntilDecay === 'number' ? ` (~${data.secondsUntilDecay}s before evidence fades)` : '';
  toast(`Body found in ${data.room}!${ds}`, 'error', 5000);
  addClueEvent('evidence', `${data.bodyName || 'Unknown'} found in ${data.room}`, data.t);
  if (typeof data.secondsUntilDecay === 'number' && data.secondsUntilDecay > 0) {
    if (G.bodyDecayTimers[data.bodyId]) clearTimeout(G.bodyDecayTimers[data.bodyId]);
    G.bodyDecayTimers[data.bodyId] = setTimeout(() => {
      toast(`Evidence in ${data.room} has decayed`, 'warning', 3000);
      G.visibleBodies = G.visibleBodies.filter(body => body.bodyId !== data.bodyId);
      addClueEvent('evidence', `Evidence decayed in ${data.room}`);
      delete G.bodyDecayTimers[data.bodyId];
      renderStationMap(); renderActionBar();
    }, data.secondsUntilDecay * 1000);
  }
  renderStationMap(); renderActionBar();
});

socket.on('evidence_decayed', (data) => {
  if (G.bodyDecayTimers[data.bodyId]) clearTimeout(G.bodyDecayTimers[data.bodyId]);
  delete G.bodyDecayTimers[data.bodyId];
  G.visibleBodies = G.visibleBodies.filter(body => body.bodyId !== data.bodyId);
  addClueEvent('evidence', `Evidence for ${data.bodyName || 'Unknown'} decayed in ${data.room}`, data.t);
  toast(`Evidence in ${data.room} has decayed`, 'warning', 3000);
  renderStationMap(); renderActionBar();
});

socket.on('bodies_update', (data) => {
  const visibleBodies = Array.isArray(data.visibleBodies) ? data.visibleBodies : [];
  visibleBodies.filter(body => body.reported).forEach(body => {
    if (G.bodyDecayTimers[body.bodyId]) clearTimeout(G.bodyDecayTimers[body.bodyId]);
    delete G.bodyDecayTimers[body.bodyId];
  });
  G.visibleBodies = visibleBodies.filter(b => b.room === G.currentRoom);
  if (data.roomPlayers) {
    Object.entries(data.roomPlayers).forEach(([room, players]) => {
      (players || []).forEach(p => {
        const gp = G.players.find(x => x.id === p.id);
        if (gp && p.id !== G.playerId) {
          gp.currentRoom = room;
          gp.isAlive = p.isAlive;
        }
      });
    });
  }
  renderStationMap(); renderActionBar();
});

function checkBodyReporting() {
  renderActionBar();
}

socket.on('tasks_updated', (data) => {
  G.tasks = data.tasks || G.tasks;
  G.completedTasks = data.completedTasks || G.completedTasks;
  recalcProgress(); updateTaskPanel(); updateTaskBar(); renderActionBar();
  saveGameState();
});

socket.on('player_task_done', () => {});
socket.on('player_doing_task', () => {});
socket.on('task_started', (data) => {
  const taskId = data?.taskId;
  const task = G.tasks.find(item => item.id === taskId);
  if (!task || (G.pendingTaskId && G.pendingTaskId !== taskId) || G.activeTaskId === taskId) return;
  clearPendingTaskStart();
  G.activeTaskId = taskId;
  G.activeTaskProgress = 0;
  G.taskCompletionPending = false;
  G.taskCancelPending = false;
  updateTaskPanel();
  openMinigame(task, data);
});
socket.on('task_start_failed', (data) => {
  if (!data?.taskId || data.taskId !== G.pendingTaskId) return;
  clearPendingTaskStart();
  updateTaskPanel();
});
socket.on('task_progress', (data) => {
  if (!data?.taskId || data.taskId !== G.activeTaskId) return;
  G.activeTaskProgress = Math.max(0, Math.min(100, Number(data.progress) || 0));
  updateTaskOperationStatus();
});

socket.on('task_completed', (data) => {
  if (!G.completedTasks.includes(data.taskId)) G.completedTasks.push(data.taskId);
  if (data.taskId === G.activeTaskId || data.taskId === G.pendingTaskId) {
    resetTaskSession();
    closeMinigame();
  }
  recalcProgress(); updateTaskPanel(); updateTaskBar(); renderActionBar();
  saveGameState();
});

socket.on('task_interrupted', (data) => {
  if (data?.taskId === G.activeTaskId || data?.taskId === G.pendingTaskId) {
    resetTaskSession();
    closeMinigame();
    updateTaskPanel();
  }
  sfx('error'); toast('Task interrupted: ' + (data?.reason || 'Unknown reason'), 'error');
});

function recalcProgress() {
  const total = G.tasks.filter(t => !t.isFake).length;
  const done  = G.completedTasks.length;
  G.taskProgress = { total, completed: done, percent: total > 0 ? (done/total)*100 : 0 };
}

function updateTaskBar() {
  const fill  = document.getElementById('task-bar-fill');
  const count = document.getElementById('task-count');
  if (fill)  fill.style.width = (G.taskProgress.percent||0) + '%';
  if (count) count.textContent = `${G.taskProgress.completed}/${G.taskProgress.total}`;
}

function updateTaskPanel() {
  const el = document.getElementById('panel-tasks');
  if (!el) return;
  el.replaceChildren();
  if (G.role === 'parasite') {
    const brief = document.createElement('section');
    brief.className = 'role-brief role-brief-parasite';
    const iconWrap = document.createElement('div');
    iconWrap.className = 'role-brief-icon';
    iconWrap.innerHTML = icon('parasite', 26);
    const label = document.createElement('p');
    label.className = 'role-brief-label';
    label.textContent = G.variant === 'alpha' ? 'Alpha Parasite' : G.variant === 'janitor' ? 'Janitor Parasite' : 'Parasite';
    const description = document.createElement('p');
    description.className = 'role-brief-copy';
    description.textContent = G.variant === 'janitor'
      ? 'Remove evidence, misdirect the crew, and eliminate the station team.'
      : 'Eliminate the crew before their task progress reaches completion.';
    brief.append(iconWrap, label, description);
    const teammates = G.players.filter(player => G.teammates.includes(player.id) && player.id !== G.playerId);
    if (teammates.length) {
      const teamBlock = document.createElement('div');
      teamBlock.className = 'role-brief-team';
      const heading = document.createElement('span');
      heading.textContent = 'Known team';
      const names = document.createElement('div');
      names.className = 'role-brief-team-list';
      teammates.forEach(player => {
        const name = document.createElement('span');
        name.textContent = player.name;
        names.appendChild(name);
      });
      teamBlock.append(heading, names);
      brief.appendChild(teamBlock);
    }
    el.appendChild(brief);
    return;
  }
  if (!G.isAlive) {
    el.innerHTML = `<div class="task-empty-state">${icon('skull', 18)}<strong>Ghost mode</strong><span>Observe the station and use the dead channel.</span></div>`;
    return;
  }
  if (!G.tasks.length) {
    el.innerHTML = '<div class="task-empty-state"><strong>No tasks assigned</strong><span>Task orders will appear when the mission begins.</span></div>';
    return;
  }
  const list = document.createElement('div');
  list.className = 'task-list';
  list.setAttribute('role', 'list');
  const taskSessionBusy = Boolean(G.pendingTaskId || G.activeTaskId);
  G.tasks.forEach(task => {
    const done  = G.completedTasks.includes(task.id);
    const here  = task.room === G.currentRoom;
    const active = task.id === G.activeTaskId;
    const pending = task.id === G.pendingTaskId;
    const openable = !done && here && !taskSessionBusy;
    const item = document.createElement(openable ? 'button' : 'div');
    item.className = `task-item${done ? ' completed' : ''}${active ? ' is-active' : ''}${pending ? ' is-pending' : ''}`;
    item.setAttribute('role', openable ? 'button' : 'listitem');
    if (openable) {
      item.type = 'button';
      item.addEventListener('click', () => openTask(task));
    }
    const dot = document.createElement('span');
    dot.className = `task-dot ${done ? 'done' : active || pending ? 'active' : 'pending'}`;
    const info = document.createElement('span');
    info.className = 'task-info';
    const name = document.createElement('strong');
    name.className = 'task-name';
    name.textContent = task.name;
    const room = document.createElement('span');
    room.className = 'task-room';
    room.textContent = task.room;
    const state = document.createElement('span');
    state.className = 'task-state';
    state.textContent = done ? 'Complete' : active ? `In progress ${G.activeTaskProgress}%` : pending ? 'Connecting' : here ? 'Ready here' : `Go to ${task.room}`;
    info.append(name, room, state);
    const badge = document.createElement('span');
    badge.className = `task-badge ${done ? 'done-badge' : active || pending ? 'active-badge' : here ? 'here-badge' : 'route-badge'}`;
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = done ? icon('check', 12) : active || pending ? icon('lab', 12) : here ? icon('check', 12) : icon('skip', 12);
    item.append(dot, info, badge);
    list.appendChild(item);
  });
  el.appendChild(list);
}

function openTask(task) {
  if (typeof task === 'string') {
    try { task = JSON.parse(task); } catch (error) { toast('Task data is invalid', 'error'); return; }
  }
  if (!task?.id || G.completedTasks.includes(task.id)) return;
  if (G.pendingTaskId || G.activeTaskId) { toast('Finish or cancel the current task first', 'warning'); return; }
  if (task.room && task.room !== G.currentRoom) { toast(`Go to ${task.room} to do this task`, 'warning'); return; }
  G.pendingTaskId = task.id;
  if (G.taskStartTimer) clearTimeout(G.taskStartTimer);
  G.taskStartTimer = setTimeout(() => {
    if (G.pendingTaskId !== task.id) return;
    clearPendingTaskStart();
    updateTaskPanel();
    toast('Task station did not respond. Try again.', 'error');
  }, 5000);
  updateTaskPanel();
  socket.emit('start_task', { roomId: G.roomId, playerId: G.playerId, taskId: task.id });
}

function clearPendingTaskStart() {
  if (G.taskStartTimer) clearTimeout(G.taskStartTimer);
  G.taskStartTimer = null;
  G.pendingTaskId = null;
}

function resetTaskSession() {
  clearPendingTaskStart();
  G.activeTaskId = null;
  G.activeTaskProgress = 0;
  G.taskCompletionPending = false;
  G.taskCancelPending = false;
}

const _minigameCleanups = [];
let _minigameReturnFocus = null;
function trackMinigameCleanup(fn) { _minigameCleanups.push(fn); }
function clearMinigameTimers() { _minigameCleanups.forEach(fn => { try { fn(); } catch(e){} }); _minigameCleanups.length = 0; }

function openMinigame(task, taskStartData = {}) {
  const titleEl = document.getElementById('minigame-title');
  const infoEl = document.getElementById('modal-task-info');
  const content = document.getElementById('minigame-content');
  const modal   = document.getElementById('minigame-modal');
  if (!modal || !content || !task) return;
  clearMinigameTimers();
  _minigameReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (titleEl) titleEl.textContent = task.name || 'Task';
  if (infoEl) infoEl.textContent = task.room ? `Station: ${task.room}` : '';
  content.innerHTML = '';
  content.removeAttribute('aria-busy');
  modal.dataset.taskId = task.id || '';
  modal.dataset.taskDuration = String(Math.max(0, Number(taskStartData.duration) || 0));
  const onSuccess = () => completeTaskSuccess(task.id);
  const isFake    = !!task.isFake;
  switch (task.minigame) {
    case 'wires':     renderWiresGame(content, onSuccess, isFake);     break;
    case 'memory':
    case 'restore':   renderMemoryGame(content, onSuccess, isFake);    break;
    case 'code':
    case 'encrypt':   renderCodeGame(content, onSuccess, isFake);      break;
    case 'stabilize':
    case 'calibrate': renderStabilizeGame(content, onSuccess, isFake); break;
    case 'scan':
    case 'cleanse':   renderScanGame(content, onSuccess, isFake);      break;
    default:          renderHoldGame(content, onSuccess, isFake);      break;
  }
  modal.setAttribute('aria-hidden', 'false');
  modal.classList.remove('hidden');
  updateTaskOperationStatus();
  requestAnimationFrame(() => {
    const firstControl = content.querySelector('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])');
    (firstControl || modal.querySelector('.btn-icon'))?.focus();
  });
}

function closeMinigame(restoreFocus = true) {
  clearMinigameTimers();
  const modal = document.getElementById('minigame-modal');
  if (!modal || modal.classList.contains('hidden')) return false;
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden', 'true');
  delete modal.dataset.taskId;
  delete modal.dataset.taskDuration;
  if (restoreFocus && _minigameReturnFocus?.isConnected) _minigameReturnFocus.focus();
  _minigameReturnFocus = null;
  return true;
}

function completeTaskSuccess(taskId) {
  if (!taskId || taskId !== G.activeTaskId || G.taskCompletionPending || G.taskCancelPending) return;
  G.taskCompletionPending = true;
  setMinigameControlsDisabled(true);
  updateTaskOperationStatus();
  sfx('taskComplete');
  socket.emit('submit_task_early', { roomId: G.roomId, playerId: G.playerId, taskId });
}

function cancelMinigame() {
  if (!G.activeTaskId) return closeMinigame();
  if (G.taskCompletionPending || G.taskCancelPending) return;
  G.taskCancelPending = true;
  setMinigameControlsDisabled(true);
  updateTaskOperationStatus();
  socket.emit('cancel_task', { roomId: G.roomId, playerId: G.playerId, taskId: G.activeTaskId });
}

function setMinigameControlsDisabled(disabled) {
  const content = document.getElementById('minigame-content');
  if (!content) return;
  content.setAttribute('aria-busy', String(disabled));
  content.querySelectorAll('button, input').forEach(control => { control.disabled = disabled; });
}

function updateTaskOperationStatus() {
  const infoEl = document.getElementById('modal-task-info');
  const modal = document.getElementById('minigame-modal');
  if (!infoEl || !modal || modal.classList.contains('hidden') || !G.activeTaskId) return;
  if (G.taskCancelPending) {
    infoEl.textContent = 'Cancelling operation';
  } else if (G.taskCompletionPending) {
    infoEl.textContent = 'Verifying completion';
  } else {
    infoEl.textContent = `Operation link ${Math.round(G.activeTaskProgress)}%`;
  }
}

function renderWiresGame(el, onSuccess, isFake) {
  const WIRE_COLORS = [
    { name: 'red', value: '#ff6b7d' },
    { name: 'blue', value: '#62cfff' },
    { name: 'green', value: '#62d7a2' },
    { name: 'amber', value: '#f7b84b' },
    { name: 'violet', value: '#ba9cff' },
  ];
  const n = 4;
  const left = shuffleArr(WIRE_COLORS.slice(0, n));
  const right= shuffleArr([...left]);
  let selected = null;
  let correct = 0;

  el.innerHTML = `<p class="minigame-instruction">Connect matching wire terminals</p>
  <div class="wires-game" id="wires-wrap">
    <div class="wire-column" id="left-col" aria-label="Left wire terminals"></div>
    <svg class="wires-canvas" id="wires-svg" aria-hidden="true"></svg>
    <div class="wire-column" id="right-col" aria-label="Right wire terminals"></div>
  </div>`;

  const lCol = el.querySelector('#left-col');
  const rCol = el.querySelector('#right-col');
  const svg  = el.querySelector('#wires-svg');

  function makeNode(wire, side) {
    const nd = document.createElement('button');
    nd.type = 'button';
    nd.className = 'wire-node';
    nd.style.setProperty('--wire-color', wire.value);
    nd.dataset.side = side;
    nd.dataset.color = wire.value;
    nd.setAttribute('aria-label', `${side} ${wire.name} wire terminal`);
    nd.addEventListener('click', ()=>handleWireClick(nd, svg, el.querySelector('#wires-wrap')));
    return nd;
  }

  left.forEach(c  => lCol.appendChild(makeNode(c,'left')));
  right.forEach(c => rCol.appendChild(makeNode(c,'right')));

  function handleWireClick(node, svg, wrap) {
    if (node.classList.contains('connected')) return;
    if (!selected) {
      el.querySelectorAll('[data-side].selected').forEach(n=>n.classList.remove('selected'));
      selected = node;
      node.classList.add('selected');
      sfx('click'); return;
    }
    if (selected.dataset.side===node.dataset.side) {
      selected.classList.remove('selected');
      selected = node;
      node.classList.add('selected');
      return;
    }
    const lN=selected.dataset.side==='left'?selected:node;
    const rN=selected.dataset.side==='right'?selected:node;
    if (lN.dataset.color===rN.dataset.color) {
      [lN, rN].forEach(item => {
        item.classList.add('connected');
        item.classList.remove('selected');
        item.disabled = true;
      });
      const wr=wrap.getBoundingClientRect();
      const lr=lN.getBoundingClientRect(); const rr=rN.getBoundingClientRect();
      const x1=lr.right-wr.left, y1=lr.top+lr.height/2-wr.top;
      const x2=rr.left -wr.left, y2=rr.top+rr.height/2-wr.top;
      const mx=(x1+x2)/2;
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`);
      path.setAttribute('stroke',lN.dataset.color); path.setAttribute('stroke-width','3');
      path.setAttribute('fill','none'); path.setAttribute('opacity','0.85');
      svg.appendChild(path);
      selected = null;
      correct++;
      sfx('taskComplete');
      if (correct===n) { const t=setTimeout(()=>{if(isFake)closeMinigame();else onSuccess();},500); trackMinigameCleanup(()=>clearTimeout(t)); }
    } else {
      sfx('error');
      selected.classList.remove('selected');
      node.classList.add('is-wrong');
      const t = setTimeout(() => node.classList.remove('is-wrong'), 300);
      trackMinigameCleanup(() => clearTimeout(t));
      selected = null;
    }
  }
}

function renderMemoryGame(el, onSuccess, isFake) {
  const GRID=4, SEQ=4;
  let sequence=[], playerSeq=[], phase='watch';

  el.innerHTML=`<p class="minigame-instruction" id="mem-status">Watch the sequence</p>
  <div class="memory-grid" id="mem-grid" aria-label="Memory sequence"></div>`;

  const grid=el.querySelector('#mem-grid');
  const status=el.querySelector('#mem-status');
  for (let i=0;i<GRID;i++) {
    const c=document.createElement('button');
    c.type='button';
    c.className='memory-cell';
    c.dataset.idx=i;
    c.setAttribute('aria-label', `Sequence cell ${i + 1}`);
    c.addEventListener('click',()=>onPlayerClick(i));
    grid.appendChild(c);
  }

  const cells=()=>grid.querySelectorAll('[data-idx]');

  function light(idx, state, dur=380){
    return new Promise(r=>{
      const c=cells()[idx];
      c.classList.add(state);
      setTimeout(()=>{ c.classList.remove(state); r(); },dur);
    });
  }

  async function showSeq(){
    phase='watch'; status.textContent='Watch the sequence...';
    cells().forEach(c=>c.disabled=true);
    await delay(600);
    for (const idx of sequence){ await light(idx,'lit',380); await delay(180); }
    phase='input'; status.textContent=`Repeat (0/${sequence.length})`;
    cells().forEach(c=>c.disabled=false);
  }

  async function onPlayerClick(idx){
    if (phase!=='input') return;
    await light(idx,'hit',200);
    playerSeq.push(idx);
    const pos=playerSeq.length-1;
    if (playerSeq[pos]!==sequence[pos]){
      sfx('error'); await light(idx,'miss',400);
      status.textContent='Wrong! Try again...'; playerSeq=[];
      await delay(700); await showSeq(); return;
    }
    sfx('click');
    if (playerSeq.length===sequence.length){
      sfx('taskComplete'); status.textContent='Sequence complete!';
      const t=setTimeout(()=>{if(isFake)closeMinigame();else onSuccess();},600); trackMinigameCleanup(()=>clearTimeout(t)); return;
    }
    status.textContent=`Repeat (${playerSeq.length}/${sequence.length})`;
  }

  for (let i=0;i<SEQ;i++) sequence.push(Math.floor(Math.random()*GRID));
  showSeq();
}

function renderCodeGame(el, onSuccess, isFake) {
  const code=Array.from({length:4},()=>Math.floor(Math.random()*10)).join('');
  let entered='';

  el.innerHTML=`<section class="code-game">
    <p class="minigame-instruction">Enter the security code</p>
    <output class="code-reference" aria-label="Security code">${code}</output>
    <output class="code-display" id="code-disp" aria-live="polite">_ _ _ _</output>
    <div class="code-keypad" aria-label="Security keypad">
      ${[1,2,3,4,5,6,7,8,9,'',0,'backspace'].map(key => {
        if (key === '') return '<span class="key-spacer" aria-hidden="true"></span>';
        const label = key === 'backspace' ? 'Delete last digit' : `Enter ${key}`;
        return `<button type="button" class="key-btn${key === 'backspace' ? ' del' : ''}${key === 0 ? ' zero' : ''}" data-k="${key}" aria-label="${label}">${key === 'backspace' ? icon('backspace', 18) : key}</button>`;
      }).join('')}
    </div>
  </section>`;

  const disp=el.querySelector('#code-disp');
  function updDisp(){ disp.textContent=(entered+'____').slice(0,4).split('').join(' '); }
  function checkCode(){
    if (entered===code){
      sfx('taskComplete');
      disp.classList.add('is-success');
      const t=setTimeout(()=>{if(isFake)closeMinigame();else onSuccess();},400);
      trackMinigameCleanup(()=>clearTimeout(t));
    } else {
      sfx('error');
      disp.classList.add('is-error');
      const t = setTimeout(()=>{ entered=''; updDisp(); disp.classList.remove('is-error'); },600);
      trackMinigameCleanup(()=>clearTimeout(t));
    }
  }
  el.querySelectorAll('[data-k]').forEach(btn=>{
    if (btn.disabled) return;
    btn.addEventListener('click',()=>{
      const k=btn.dataset.k;
      if (k==='backspace') { entered=entered.slice(0,-1); updDisp(); return; }
      if (entered.length>=4) return;
      entered+=k; updDisp();
      sfx('click');
      if (entered.length===4) checkCode();
    });
  });
}

function renderStabilizeGame(el, onSuccess, isFake) {
  const target=30+Math.floor(Math.random()*40), tol=8;
  el.innerHTML=`<section class="stab-game">
    <p class="minigame-instruction">Move the control into the calibrated zone</p>
    <div class="stab-zone" aria-hidden="true">
      <div id="stab-zone" class="stab-target"></div>
      <div id="stab-ind" class="stab-indicator"></div>
    </div>
    <input class="stab-slider" type="range" id="stab-sl" min="0" max="100" value="50" aria-label="Stability level">
    <output id="stab-val" class="stab-display" aria-live="polite">50</output>
    <button type="button" id="stab-ok" class="minigame-confirm">Confirm calibration</button>
  </section>`;

  const zone=el.querySelector('#stab-zone'),ind=el.querySelector('#stab-ind');
  const sl=el.querySelector('#stab-sl'),val=el.querySelector('#stab-val');
  zone.style.left=(target-tol)+'%'; zone.style.width=(tol*2)+'%';

  sl.addEventListener('input',()=>{
    const v=parseInt(sl.value); val.textContent=v; ind.style.left=v+'%'; sfx('toggle');
  });
  ind.style.left='50%';

  el.querySelector('#stab-ok').addEventListener('click',()=>{
    const v=parseInt(sl.value);
    if (Math.abs(v-target)<=tol){
      sfx('taskComplete');
      val.classList.add('is-success');
      const t=setTimeout(()=>{if(isFake)closeMinigame();else onSuccess();},400);
      trackMinigameCleanup(()=>clearTimeout(t));
    } else {
      sfx('error');
      val.classList.add('is-error');
      const t = setTimeout(()=>val.classList.remove('is-error'),500);
      trackMinigameCleanup(()=>clearTimeout(t));
      toast('Not in range - try again','warning');
    }
  });
}

function bindHoldProgress({ button, ring, total, drainStep, activeBackground, onComplete }) {
  const STEP = 50;
  let holdInterval = null;
  let drainInterval = null;
  let completionTimer = null;
  let progress = 0;
  let completed = false;

  const draw = () => { ring.style.strokeDashoffset = 276 * (1 - progress / total); };
  const stopDrain = () => {
    if (drainInterval) clearInterval(drainInterval);
    drainInterval = null;
  };
  const stopHold = () => {
    if (holdInterval) clearInterval(holdInterval);
    holdInterval = null;
    button.classList.remove('holding');
    button.style.background = 'transparent';
    if (completed || progress <= 0 || drainInterval) return;
    drainInterval = setInterval(() => {
      progress = Math.max(0, progress - drainStep);
      draw();
      if (progress <= 0) stopDrain();
    }, STEP);
  };
  const startHold = (event) => {
    if (completed || holdInterval) return;
    event?.preventDefault();
    stopDrain();
    if (event?.pointerId !== undefined) button.setPointerCapture?.(event.pointerId);
    button.classList.add('holding');
    button.style.background = activeBackground;
    holdInterval = setInterval(() => {
      progress = Math.min(progress + STEP, total);
      draw();
      if (progress < total) return;
      completed = true;
      stopHold();
      sfx('taskComplete');
      completionTimer = setTimeout(onComplete, 300);
    }, STEP);
  };
  const keyDown = (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) startHold(event);
  };
  const keyUp = (event) => {
    if (event.key === ' ' || event.key === 'Enter') stopHold();
  };

  button.addEventListener('pointerdown', startHold);
  button.addEventListener('pointerup', stopHold);
  button.addEventListener('pointercancel', stopHold);
  button.addEventListener('lostpointercapture', stopHold);
  button.addEventListener('keydown', keyDown);
  button.addEventListener('keyup', keyUp);
  trackMinigameCleanup(() => {
    if (holdInterval) clearInterval(holdInterval);
    if (drainInterval) clearInterval(drainInterval);
    if (completionTimer) clearTimeout(completionTimer);
    holdInterval = drainInterval = completionTimer = null;
  });
}

function renderScanGame(el, onSuccess, isFake) {
  el.innerHTML=`<section class="hold-game scan-game">
    <p class="minigame-instruction">Hold to complete the sample scan</p>
    <div class="hold-ring-wrap">
      <svg viewBox="0 0 100 100" class="hold-ring" aria-hidden="true">
        <circle cx="50" cy="50" r="44" stroke="var(--border,#2a3040)" stroke-width="8" fill="none"/>
        <circle id="scan-ring" cx="50" cy="50" r="44" stroke="var(--green,#2ecc71)" stroke-width="8" fill="none"
          stroke-dasharray="276" stroke-dashoffset="276" stroke-linecap="round" transform="rotate(-90 50 50)"/>
      </svg>
      <span class="hold-ring-icon" aria-hidden="true">${icon('lab',24)}</span>
    </div>
    <button type="button" id="scan-btn" class="hold-control hold-control-success">Hold to scan</button>
  </section>`;

  const ring=el.querySelector('#scan-ring');
  const btn=el.querySelector('#scan-btn');
  bindHoldProgress({
    button: btn, ring, total: 3000, drainStep: 100,
    activeBackground: 'rgba(46,204,113,0.2)',
    onComplete: isFake ? () => closeMinigame() : onSuccess,
  });
}

function renderHoldGame(el, onSuccess, isFake) {
  el.innerHTML=`<section class="hold-game">
    <p class="minigame-instruction">Maintain the control signal to complete the task</p>
    <div class="hold-ring-wrap">
      <svg viewBox="0 0 100 100" class="hold-ring" aria-hidden="true">
        <circle cx="50" cy="50" r="44" stroke="var(--border,#2a3040)" stroke-width="8" fill="none"/>
        <circle id="hold-ring" cx="50" cy="50" r="44" stroke="var(--accent,#00d4ff)" stroke-width="8" fill="none"
          stroke-dasharray="276" stroke-dashoffset="276" stroke-linecap="round" transform="rotate(-90 50 50)"/>
      </svg>
      <span class="hold-ring-icon" aria-hidden="true">${icon('sabotage',22)}</span>
    </div>
    <button type="button" id="hold-btn" class="hold-control">Hold to complete</button>
  </section>`;

  const ring=el.querySelector('#hold-ring');
  const btn=el.querySelector('#hold-btn');
  bindHoldProgress({
    button: btn, ring, total: 2500, drainStep: 150,
    activeBackground: 'rgba(0,212,255,0.12)',
    onComplete: isFake ? () => closeMinigame() : onSuccess,
  });
}

function killTarget() {
  if (G.role!=='parasite'||!G.isAlive) return;
  if (G.killCooldown>0) { toast(`Kill cooldown: ${G.killCooldown}s`,'warning'); return; }
  const targets=G.players.filter(p=>p.id!==G.playerId&&p.isAlive&&p.currentRoom===G.currentRoom&&!G.teammates.includes(p.id));
  if (!targets.length) { toast('No targets in this room','warning'); return; }
  if (targets.length===1) { doKill(targets[0].id); return; }
  openActionPicker({
    title: 'Select target', description: 'Choose a player in your room', tone: 'danger',
    options: targets.map((target, index) => ({ id: target.id, label: target.name, color: playerColor(index) })),
    onSelect: option => doKill(option.id),
  });
}

window.doKill = function(targetId) {
  sfx('killConfirm');
  socket.emit('kill_player', { roomId: G.roomId, playerId: G.playerId, targetPlayerId: targetId });
};

socket.on('kill_confirmed', (data) => {
  if (data.blocked) { toast('Kill blocked by the Medic!','warning'); return; }
  G.killCooldown=data.cooldownSeconds||45; G.killCooldownMax=G.killCooldown;
  startKillCooldown(); toast('Target eliminated','success'); renderActionBar();
});

socket.on('you_were_killed', () => {
  G.isAlive=false; sfx('killConfirm'); toast('You were killed!','error',6000);
  initDeadOverlay(); renderActionBar(); updateTaskPanel(); renderStationMap();
  saveGameState();
});

socket.on('you_were_ejected', () => {
  G.isAlive=false; toast('You were ejected!','error',5000);
  initDeadOverlay(); renderActionBar(); updateTaskPanel();
  saveGameState();
});

socket.on('dead_chat_enabled', () => {});
socket.on('medic_save', (data) => {
  toast('The Medic saved you!','success',5000);
  addClueEvent('save', `Medic shield blocked an attack in ${data.attackerRoom || G.currentRoom}`, data.t);
});
socket.on('parasite_kill_update', () => {});

socket.on('medic_protect_confirmed', (data) => {
  G.medicUsed = true;
  renderActionBar(); saveGameState();
  toast(`You are protecting ${data.targetName}`,'success');
});
socket.on('inspect_room_result', (data) => {
  G.detectiveUsed = true;
  renderActionBar(); saveGameState();
  const visits=(Array.isArray(data.visits) ? data.visits : []).map(v=>`${String(v.playerName || 'Unknown')} (${v.secondsAgo}s ago)`).join(', ')||'No recent activity';
  toast(`Inspector: ${data.room} - ${visits}`,'info',7000);
  addClueEvent('inspect', `${data.room}: ${visits}`, data.t);
});

socket.on('camera_result', (data) => {
  startCameraCooldown(data.cooldownSeconds || 15);
  const visits=(Array.isArray(data.visits) ? data.visits : []).map(v=>`${String(v.playerName || 'Unknown')} (${v.secondsAgo}s ago)`).join(', ')||'No activity detected';
  toast(`Camera feed: ${data.room} - ${visits}`,'info',7000);
  addClueEvent('camera', `${data.room}: ${visits}`, data.t);
});

socket.on('body_cleaned', (data) => {
  if (data.cleanedById === G.playerId) G.janitorUsed = true;
  G.visibleBodies = G.visibleBodies.filter(b => b.bodyId !== data.bodyId);
  toast(`Body cleaned in ${data.room}!`, 'warning', 4000);
  addClueEvent('cleanup', `You removed evidence in ${data.room}`, data.t);
  renderStationMap(); renderActionBar();
});

socket.on('clue_event', (data) => {
  addClueEvent(data.type, data.text, data.t);
});

function startKillCooldown() {
  if (G.killCooldownTimer) clearInterval(G.killCooldownTimer);
  G.killCooldownTimer=setInterval(()=>{
    G.killCooldown=Math.max(0,G.killCooldown-1); renderActionBar();
    if (G.killCooldown<=0){ clearInterval(G.killCooldownTimer); G.killCooldownTimer=null; toast('Kill ready!','info'); sfx('notify'); }
  },1000);
}

// Renders a circular cooldown sweep on the kill button (SVG overlay ring).
function updateKillCooldownRing() {
  const badge=document.getElementById('kill-cooldown');
  if (!badge) return;
  if (G.killCooldown>0 && G.killCooldownMax>0) {
    const R=15.9, CIRC=2*Math.PI*R; // r=15.9 gives about 100 circumference
    const frac=G.killCooldown/G.killCooldownMax;
    badge.style.display='flex';
    badge.innerHTML=
      `<svg viewBox="0 0 36 36" class="cd-ring-svg">`+
      `<circle cx="18" cy="18" r="${R}" class="cd-ring-bg"/>`+
      `<circle cx="18" cy="18" r="${R}" class="cd-ring-fill" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC*(1-frac)}"/>`+
      `</svg><span class="cd-num">${G.killCooldown}</span>`;
  } else {
    badge.style.display='none'; badge.innerHTML='';
  }
}

function reportBody() {
  const b=G.visibleBodies.find(x=>x.room===G.currentRoom&&!x.reported);
  if (!b) return;
  if (G.bodyDecayTimers[b.bodyId]) clearTimeout(G.bodyDecayTimers[b.bodyId]);
  delete G.bodyDecayTimers[b.bodyId];
  sfx('bodyReport');
  socket.emit('report_body', { roomId: G.roomId, playerId: G.playerId, bodyId: b.bodyId });
}

function callMeeting() {
  sfx('click');
  socket.emit('call_emergency', { roomId: G.roomId, playerId: G.playerId });
}

function openSabotagePanel() {
  const panel = document.getElementById('sabotage-panel');
  const trigger = document.getElementById('btn-sabotage');
  if (!panel || !panel.classList.contains('hidden')) return;
  setChatOpen(false); // FIX: both panels anchor bottom-right and were able
                       // to render stacked on top of each other.
  _sabotageReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : trigger;
  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden', 'false');
  trigger?.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => panel.querySelector('button:not(:disabled)')?.focus());
}
let _sabotageReturnFocus = null;
function closeSabotagePanel(restoreFocus = true) {
  const panel = document.getElementById('sabotage-panel');
  if (!panel || panel.classList.contains('hidden')) return false;
  panel.classList.add('hidden');
  panel.setAttribute('aria-hidden', 'true');
  document.getElementById('btn-sabotage')?.setAttribute('aria-expanded', 'false');
  if (restoreFocus && _sabotageReturnFocus?.isConnected) _sabotageReturnFocus.focus();
  _sabotageReturnFocus = null;
  return true;
}
function triggerSabotage(type) {
  closeSabotagePanel();
  socket.emit('trigger_sabotage', { roomId: G.roomId, playerId: G.playerId, sabotageType: type });
}

socket.on('sabotage_triggered', (data) => {
  G.activeSabotage={ type: data.type, name: data.name };
  updateSabotageBanner(); renderActionBar(); renderStationMap();
  updateChatConnectionState();
  saveGameState();
  if (data.type==='reactor') { sfx('reactorMeltdown'); toast('REACTOR MELTDOWN - Fix immediately!','error',6000); }
  else { sfx('sabotageAlarm'); toast(`${data.name} sabotage!`,'error',5000); }
});

function clearAllSabotageFx() {
  document.querySelector('.lights-out-overlay')?.classList.remove('active');
  document.querySelector('.comms-glitch-overlay')?.classList.remove('active');
  stopReactorCountdown();
}
socket.on('sabotage_cleared', () => { G.activeSabotage=null; clearAllSabotageFx(); updateSabotageBanner(); renderActionBar(); renderStationMap(); updateChatConnectionState(); saveGameState(); toast('Sabotage fixed!','success'); });
socket.on('sabotage_fixed', (data) => { G.activeSabotage=null; clearAllSabotageFx(); updateSabotageBanner(); renderActionBar(); updateChatConnectionState(); saveGameState(); toast(`${data.sabotageType} fixed by ${data.fixedBy}!`,'success'); });

socket.on('lights_out',      () => { sfx('doorsLocked'); document.querySelector('.lights-out-overlay')?.classList.add('active');    toast('Lights out!','warning',5000); });
socket.on('lights_restored', () => { document.querySelector('.lights-out-overlay')?.classList.remove('active'); toast('Lights restored!','success'); });

socket.on('reactor_meltdown',   (d) => { startReactorCountdown(d.duration||45000); window.ParasiteAudio?.sfx?.startReactorLoop?.(); });
socket.on('reactor_stabilized', ()  => { stopReactorCountdown(); toast('Reactor stabilized!','success'); });
socket.on('reactor_exploded',   ()  => { stopReactorCountdown(); });

socket.on('doors_locked',   (d) => { sfx('doorsLocked'); (d.rooms||[]).forEach(r=>G.doors[r]=true); renderStationMap(); saveGameState(); toast('Doors locked!','warning'); });
socket.on('doors_unlocked', ()  => { Object.keys(G.doors).forEach(k=>G.doors[k]=false); renderStationMap(); saveGameState(); toast('Doors unlocked!','success'); });

socket.on('comms_down',     () => { sfx('commsDown'); document.querySelector('.comms-glitch-overlay')?.classList.add('active'); toast('Communications down!','warning',5000); });
socket.on('comms_restored', () => { document.querySelector('.comms-glitch-overlay')?.classList.remove('active'); toast('Communications restored!','success'); });

function fixSabotage() {
  if (!G.activeSabotage) return;
  const LOC={ lights:'Lab', reactor:'Reactor', doors:'Security', comms:'Communications' };
  if (G.currentRoom!==LOC[G.activeSabotage.type]) { toast(`Go to ${LOC[G.activeSabotage.type]} to fix!`,'warning'); return; }
  socket.emit('fix_sabotage', { roomId: G.roomId, playerId: G.playerId, sabotageType: G.activeSabotage.type });
}

socket.on('fix_progress_start',  () => { sfx('moveStart'); showFixProgress(0); });
socket.on('fix_progress_update', (d) => { updateFixProgress(d && d.progress); updateSabotageProgressBar(d && d.progress); });
socket.on('fix_completed',       () => { sfx('taskComplete'); toast('Fix complete!','success'); hideFixProgress(); });

// Fix progress overlay near action bar + thin bar inside sabotage banner.
function showFixProgress(pct) {
  let el=document.getElementById('fix-progress');
  if (!el) {
    el=document.createElement('div'); el.id='fix-progress'; el.className='move-progress';
    el.innerHTML='<div class="move-progress-fill" id="fix-progress-fill" style="background:linear-gradient(90deg,rgba(0,255,136,0.25),rgba(0,255,136,0.55))"></div><span class="move-progress-label" style="color:var(--green)">FIXING...</span>';
    (document.querySelector('#screen-game .station-wrap') || document.getElementById('screen-game'))?.appendChild(el);
  }
  el.style.display='flex';
  const f=document.getElementById('fix-progress-fill'); if(f) f.style.width=(pct||0)+'%';
}
function updateFixProgress(pct) {
  if (typeof pct!=='number') return;
  const f=document.getElementById('fix-progress-fill'); if(f) f.style.width=Math.min(100,pct)+'%';
}
function hideFixProgress() {
  const f=document.getElementById('fix-progress-fill'); if(f) f.style.width='100%';
  setTimeout(()=>{const el=document.getElementById('fix-progress'); if(el) el.style.display='none';},200);
  updateSabotageProgressBar(null);
}
function updateSabotageProgressBar(pct) {
  const wrap=document.getElementById('sabotage-progress');
  const fill=document.getElementById('sabotage-progress-fill');
  if (!wrap||!fill) return;
  if (typeof pct==='number') { wrap.style.display='block'; fill.style.width=Math.min(100,pct)+'%'; wrap.setAttribute('aria-valuenow',Math.min(100,Math.round(pct))); }
  else { wrap.style.display='none'; fill.style.width='0%'; }
}

function setHudTabState(activePanel, expanded = false) {
  document.querySelectorAll('.hud-tab').forEach(tab => {
    const active = tab.dataset.panel === activePanel;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.setAttribute('aria-expanded', String(active && expanded));
  });
}

function stopCameraCooldown() {
  if (G.cameraCooldownTimer) clearInterval(G.cameraCooldownTimer);
  G.cameraCooldownTimer = null;
}

function startCameraCooldown(seconds) {
  stopCameraCooldown();
  G.cameraCooldown = Math.max(0, Math.ceil(Number(seconds) || 0));
  renderActionBar(); saveGameState();
  if (!G.cameraCooldown) return;
  G.cameraCooldownTimer = setInterval(() => {
    G.cameraCooldown = Math.max(0, G.cameraCooldown - 1);
    renderActionBar();
    if (!G.cameraCooldown) {
      stopCameraCooldown();
      saveGameState();
      toast('Cameras ready!', 'info');
    }
  }, 1000);
}

function setChatOpen(open) {
  const panel = document.getElementById('chat-panel');
  if (!panel) return;
  panel.classList.toggle('hidden', !open);
  panel.setAttribute('aria-hidden', String(!open));
  document.body.classList.toggle('comms-open', open);
  if (open) {
    chatUnreadCount = 0;
    syncChatBadge();
    closeGamePanel(false);
    closeSabotagePanel(false); // FIX: same bottom-right anchor as sabotage panel
    setHudTabState('chat', true);
    updateChatConnectionState();
    document.getElementById('chat-input')?.focus();
    scrollChatToBottom();
  } else {
    const selected = document.querySelector('.panel-tabs .tab.active')?.dataset.panel || 'tasks';
    setHudTabState(selected, false);
  }
}

function toggleChat() {
  const panel = document.getElementById('chat-panel');
  setChatOpen(!!panel?.classList.contains('hidden'));
}

function updateChatCounter(input, counterId) {
  const el = document.getElementById(counterId);
  if (!input || !el) return;
  const len = input.value.length;
  if (len < 150) { el.textContent = ''; el.classList.remove('warn'); updateChatConnectionState(); return; }
  el.textContent = `${len}/200`;
  el.classList.toggle('warn', len >= 190);
  updateChatConnectionState();
}
window.updateChatCounter = updateChatCounter;

function sendChat(event) {
  event?.preventDefault();
  const inp = document.getElementById('chat-input');
  const msg = inp?.value.trim();
  if (!msg || pendingChatMessage) return false;
  if (!isCrewChatAvailable()) {
    updateChatConnectionState();
    toast(socket.connected ? 'Crew channel is not available right now.' : 'Reconnecting to the crew channel.', 'warning');
    return false;
  }

  const clientMessageId = makeChatMessageId();
  pendingChatMessage = { id: clientMessageId, message: msg };
  addChat({
    playerId: G.playerId,
    playerName: G.playerName,
    message: msg,
    clientMessageId,
    isDead: !G.isAlive,
    pending: true,
  });
  inp.value='';
  updateChatCounter(inp, 'chat-char-count');
  const socketEvent = !G.isAlive ? 'dead_chat_message' : 'chat_message';
  socket.emit(socketEvent, { roomId: G.roomId, playerId: G.playerId, message: msg, clientMessageId });
  pendingChatTimer = setTimeout(() => {
    if (!pendingChatMessage || pendingChatMessage.id !== clientMessageId) return;
    removePendingChatMessage(clientMessageId);
    restorePendingChatMessage(msg);
    toast('Transmission was not delivered. Try again.', 'error');
  }, CHAT_DELIVERY_TIMEOUT_MS);
  updateChatConnectionState();
  return false;
}

function sendMeetingChat() {
  const inp=document.getElementById('meeting-chat-input');
  const msg=inp?.value.trim(); if (!msg) return;
  inp.value='';
  updateChatCounter(inp, 'meeting-char-count');
  const event = !G.isAlive ? 'dead_chat_message' : 'chat_message';
  socket.emit(event, { roomId: G.roomId, playerId: G.playerId, message: msg });
}

socket.on('chat_message', (data) => {
  if (data.playerId === G.playerId && data.clientMessageId === pendingChatMessage?.id) {
    markChatMessageDelivered(data.clientMessageId);
    clearPendingChatMessage();
  }
  markChatUnread(data); addChat(data); sfx('notify');
});
socket.on('dead_chat_message', (data) => {
  if (data.playerId === G.playerId && data.clientMessageId === pendingChatMessage?.id) {
    markChatMessageDelivered(data.clientMessageId);
    clearPendingChatMessage();
  }
  markChatUnread(data); addChat({ ...data, isDead: true });
});
socket.on('chat_delivered', (data) => {
  if (data?.clientMessageId !== pendingChatMessage?.id) return;
  markChatMessageDelivered(data.clientMessageId);
  clearPendingChatMessage();
});

function addChat(data) {
  const color = playerColorById(data.playerId);
  const isMe = data.playerId === G.playerId;
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const initial = (data.playerName || '?').trim().charAt(0).toUpperCase() || '?';

  const build = (container) => {
    const existing = data.clientMessageId
      ? [...container.querySelectorAll('[data-client-message-id]')]
        .find((element) => element.dataset.clientMessageId === data.clientMessageId)
      : null;
    if (existing) {
      existing.classList.remove('is-pending');
      return existing;
    }

    const last = container.lastElementChild;
    const grouped = last && last.dataset && last.dataset.pid === String(data.playerId)
      && last.dataset.dead === String(!!data.isDead) && !last.dataset.system;

    if (grouped) {
      // Same sender as the last message: append as a new line inside the
      // existing group instead of repeating name/avatar (like modern chat apps).
      const bubbles = last.querySelector('.chat-bubbles');
      const row = document.createElement('div');
      row.className = 'chat-bubble' + (data.pending ? ' is-pending' : '');
      if (data.clientMessageId) row.dataset.clientMessageId = data.clientMessageId;
      row.innerHTML = `${data.proximity ? '<span class="chat-local-tag">local</span> ' : ''}<span class="chat-text">${esc(data.message)}</span>`;
      bubbles.appendChild(row);
      last.querySelector('.chat-time').textContent = time;
      return last;
    }

    const wrap = document.createElement('div');
    wrap.className = 'chat-msg' + (data.isDead ? ' dead' : '') + (isMe ? ' mine' : '') + (data.pending ? ' is-pending' : '');
    wrap.dataset.pid = String(data.playerId);
    wrap.dataset.dead = String(!!data.isDead);
    if (data.clientMessageId) wrap.dataset.clientMessageId = data.clientMessageId;
    wrap.innerHTML = `
      <div class="chat-avatar" style="background:${color}">${esc(initial)}</div>
      <div class="chat-content">
        <div class="chat-meta">
          <span class="chat-name" style="color:${color}">${esc(data.playerName)}</span>
          ${data.isDead ? `<span class="chat-dead-tag" title="Sent from beyond">${icon('skull', 11)}</span>` : ''}
          <span class="chat-time">${time}</span>
        </div>
        <div class="chat-bubbles">
          <div class="chat-bubble">${data.proximity ? '<span class="chat-local-tag">local</span> ' : ''}<span class="chat-text">${esc(data.message)}</span></div>
        </div>
      </div>`;
    container.appendChild(wrap);
    return wrap;
  };

  const gameChatEl = document.getElementById('chat-messages');
  if (gameChatEl) {
    const nearBottom = gameChatEl.scrollHeight - gameChatEl.scrollTop - gameChatEl.clientHeight < 60;
    build(gameChatEl);
    if (nearBottom || isMe) gameChatEl.scrollTop = gameChatEl.scrollHeight;
    else bumpUnreadIndicator(gameChatEl);
  }
  const meetEl = document.getElementById('meeting-messages');
  if (meetEl) { build(meetEl); meetEl.scrollTop = meetEl.scrollHeight; }
}

function bumpUnreadIndicator(container) {
  const wrap = container.closest('.chat-panel');
  const jump = wrap?.querySelector('.chat-jump-latest');
  if (jump) jump.classList.remove('hidden');
}
window.scrollChatToBottom = function scrollChatToBottom() {
  const el = document.getElementById('chat-messages');
  if (el) el.scrollTop = el.scrollHeight;
  document.querySelector('.chat-jump-latest')?.classList.add('hidden');
};

function isMobileGameLayout() {
  return window.matchMedia('(max-width: 768px)').matches;
}

function closeGamePanel(restoreTabs = true) {
  const mobile = isMobileGameLayout();
  const panel = document.getElementById('side-panel');
  panel?.classList.remove('open');
  if (panel) panel.setAttribute('aria-hidden', String(mobile));
  document.getElementById('mobile-panel-backdrop')?.classList.add('hidden');
  if (restoreTabs) {
    const selected = document.querySelector('.panel-tabs .tab.active')?.dataset.panel || 'tasks';
    setHudTabState(selected, false);
    if (mobile) document.querySelector(`.hud-tab[data-panel="${selected}"]`)?.focus();
  }
}

function switchPanel(which) {
  if (which !== 'tasks' && which !== 'players') return;
  setChatOpen(false);
  document.querySelectorAll('.panel-tabs .tab').forEach(t => {
    const active = t.dataset.panel === which;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.getElementById('panel-tasks')?.classList.toggle('hidden', which!=='tasks');
  document.getElementById('panel-players')?.classList.toggle('hidden', which!=='players');
  if (which==='players') updatePlayersPanel();
  const title = document.getElementById('mobile-panel-title');
  if (title) title.textContent = which === 'tasks' ? 'Mission Tasks' : 'Crew Status';
  const contextTitle = document.getElementById('context-panel-title');
  if (contextTitle) contextTitle.textContent = which === 'tasks' ? 'Task Manifest' : 'Crew Roster';
  const mobile = isMobileGameLayout();
  const panel = document.getElementById('side-panel');
  const wasOpen = mobile && panel?.classList.contains('open');
  panel?.classList.toggle('open', mobile);
  if (panel) panel.setAttribute('aria-hidden', 'false');
  document.getElementById('mobile-panel-backdrop')?.classList.toggle('hidden', !mobile);
  setHudTabState(which, mobile);
  if (mobile && !wasOpen) panel?.querySelector('.mobile-panel-header button')?.focus();
}

window.closeGamePanel = closeGamePanel;

socket.on('meeting_started', (data) => {
  sfx('meetingCalled'); G.hasVoted=false; G.votePending=false; G.votedFor=null; G.phase='meeting';
  const title=document.getElementById('meeting-title');
  const sub=document.getElementById('meeting-sub');
  if (title) title.innerHTML = data.reason==='body_reported' ? `${icon('report',18)} Body Reported` : `${icon('bell',18)} Emergency Meeting`;
  if (sub)   sub.textContent  =data.reason==='body_reported'?`${data.callerName} reported a body`:`Called by ${data.callerName}`;
  const msgs=document.getElementById('meeting-messages');
  if (msgs) msgs.innerHTML='';
  renderMeetingPreview();
  showScreen('screen-meeting');
  startCountdown('meeting-timer', data.duration||30000);
});

function renderMeetingPreview() {
  const preview = document.getElementById('vote-preview');
  if (!preview) return;
  const alive = G.players.filter(player => player.isAlive !== false);
  preview.innerHTML = `<p class="meeting-eligible">${alive.length} crew eligible to vote</p>` + alive.map(player => `
    <div class="meeting-player">
      <span class="player-dot" style="background:${playerColorById(player.id)}"></span>
      <span>${esc(player.name)}</span>
    </div>`).join('');
}

socket.on('voting_started', (data) => {
  G.phase='voting'; G.hasVoted=false; G.votePending=false; G.votedFor=null;
  G.votingPlayers=data.players||[]; sfx('votingStarted');
  showScreen('screen-voting');
  renderVoteGrid(G.votingPlayers);
  updateVoteProgress(0, G.votingPlayers.length);
  updateVoteSelectionStatus('Select one player or skip');
  startCountdown('voting-timer', data.duration||20000);
  saveGameState();
});

socket.on('voting_players_updated', (data) => {
  G.votingPlayers=data.players||[];
  renderVoteGrid(G.votingPlayers);
});

function renderVoteGrid(list) {
  const grid=document.getElementById('vote-grid');
  if (!grid) return;
  grid.innerHTML=list.map((p,i)=>{
    const isMe=p.id===G.playerId;
    const selected=G.votedFor===p.id;
    const disabled=isMe||!G.isAlive||G.hasVoted||G.votePending;
    return `<button type="button" class="vote-card${selected?' voted':''}" data-id="${p.id}" onclick="castVote('${p.id}')" ${disabled?'disabled':''} aria-pressed="${selected}" aria-label="Vote for ${esc(p.name)}${isMe?' (you, unavailable)':''}">
      <div class="vote-avatar" style="background:${playerColor(i)}">${esc(p.name).charAt(0).toUpperCase()}</div>
      <div class="vote-name">${esc(p.name)}${isMe?' <small>(you)</small>':''}</div>
      <div class="vote-check" aria-hidden="true">${selected?icon('check',16):''}</div>
    </button>`;
  }).join('');
  const skip=document.getElementById('btn-skip-vote');
  if (skip) {
    const selected=G.votedFor==='skip';
    skip.disabled=!G.isAlive||G.hasVoted||G.votePending;
    skip.classList.toggle('voted',selected);
    skip.setAttribute('aria-pressed',String(selected));
  }
}

function castVote(id) {
  if (G.hasVoted||G.votePending||!G.isAlive) return;
  if (id!=='skip'&&!G.votingPlayers.some(player=>player.id===id&&player.id!==G.playerId)) return;
  G.votePending=true; G.votedFor=id; sfx('voteCast');
  renderVoteGrid(G.votingPlayers);
  updateVoteSelectionStatus('Submitting vote...');
  socket.emit('submit_vote', { roomId: G.roomId, playerId: G.playerId, votedPlayerId: id });
}

function skipVote() { if (!G.hasVoted) castVote('skip'); }

function updateVoteSelectionStatus(message) {
  const status=document.getElementById('vote-selection-status');
  if (status) status.textContent=message;
}

function updateVoteProgress(votedCount, totalAlive) {
  const progress=document.getElementById('voting-progress');
  if (progress) progress.textContent=`${votedCount||0}/${totalAlive||0} voted`;
}

socket.on('vote_confirmed', () => {
  G.votePending=false; G.hasVoted=true;
  renderVoteGrid(G.votingPlayers);
  const target=G.votedFor==='skip'?'Skip':G.votingPlayers.find(player=>player.id===G.votedFor)?.name||'Recorded';
  updateVoteSelectionStatus(`Vote locked: ${target}`);
  toast('Vote locked','success');
});
socket.on('vote_update', (data) => {
  if (data) updateVoteProgress(data.votedCount, data.totalAlive);
});

socket.on('voting_results', (data) => {
  clearMeetingTimers(); G.phase='results';
  showScreen('screen-results');
  saveGameState();

  const resultsIcon=document.getElementById('results-icon');
  const title=document.getElementById('results-title');
  const sub=document.getElementById('results-sub');
  const bd=document.getElementById('vote-breakdown');

  title.style.color='';
  if (data.tie)          { resultsIcon.innerHTML = icon('tie',40); title.textContent='TIE - No Ejection'; sub.textContent='The highest vote was tied.'; }
  else if (!data.ejected){ resultsIcon.innerHTML = icon('skip',40); title.textContent='Vote Skipped';        sub.textContent='The crew chose not to eject anyone.'; }
  else {
    const wasP=data.wasParasite;
    resultsIcon.innerHTML = wasP ? icon('check',40) : icon('cross',40);
    title.textContent=`${esc(data.ejectedName)} ejected`;
    title.style.color=wasP?'var(--green)':'var(--red)';
    sub.textContent=wasP?`${esc(data.ejectedName)} was a Parasite!`:`${esc(data.ejectedName)} was Human. Oops.`;
    sfx('bodyReport');
  }

  if (bd && data.votes && Object.keys(data.votes).length>0) {
    const entries=Object.entries(data.votes).sort((a,b)=>b[1]-a[1]);
    const maxVotes=Math.max(...entries.map(([,count])=>count),1);
    bd.innerHTML=entries.map(([pid,count])=>{
      const p=G.players.find(x=>x.id===pid);
      const nm=p?p.name:(pid==='skip'?'Skip':'Unknown');
      return `<div class="breakdown-row" role="listitem">
        <div class="breakdown-label"><span class="breakdown-name">${esc(nm)}</span><span class="breakdown-count">${count}</span></div>
        <div class="breakdown-track" aria-hidden="true"><div class="breakdown-fill" style="width:${Math.round((count/maxVotes)*100)}%"></div></div>
      </div>`;
    }).join('');
  } else if (bd) bd.innerHTML='<p class="anonymous-result">Anonymous voting enabled</p>';

  startResultsCountdown(data.duration||6000);
});

function startResultsCountdown(duration) {
  if (G.resultsTimer) clearInterval(G.resultsTimer);
  const total=Math.max(1000,duration);
  const started=Date.now();
  const text=document.getElementById('results-return-text');
  const fill=document.getElementById('results-return-fill');
  const tick=()=>{
    const remaining=Math.max(0,total-(Date.now()-started));
    if (text) text.textContent=`Returning to station in ${Math.ceil(remaining/1000)}s`;
    if (fill) fill.style.width=`${Math.max(0,(remaining/total)*100)}%`;
    if (remaining<=0) {
      clearInterval(G.resultsTimer); G.resultsTimer=null;
      if (G.phase!=='game_over') {
        G.hasVoted=false; G.votedFor=null; G.votingPlayers=[];
        showScreen('screen-game'); renderStationMap(); updateHUD(); renderActionBar(); updateSabotageBanner();
      }
    }
  };
  tick();
  G.resultsTimer=setInterval(tick,200);
}

socket.on('game_over', (data) => {
  G.phase='game_over'; clearMeetingTimers(); stopReactorCountdown(); clearSession();
  Object.values(G.bodyDecayTimers).forEach(clearTimeout); G.bodyDecayTimers = {};
  showScreen('screen-gameover');
  const gameoverIcon=document.getElementById('gameover-icon');
  const title=document.getElementById('gameover-title');
  const reason=document.getElementById('gameover-reason');
  const outcome=document.getElementById('gameover-outcome');
  const grid=document.getElementById('gameover-results');
  const iAmParasite = G.role==='parasite';
  const humansWon   = data.winner==='humans';
  const iWon        = (iAmParasite && !humansWon) || (!iAmParasite && humansWon);
  if (outcome) { outcome.textContent=iWon?'Victory':'Defeat'; outcome.className=`gameover-outcome ${iWon?'victory':'defeat'}`; }
  if (humansWon){ gameoverIcon.innerHTML = icon('star',40); title.textContent='HUMANS WIN!'; title.style.color='var(--green)'; }
  else          { gameoverIcon.innerHTML = icon('skull',40); title.textContent='PARASITES WIN!'; title.style.color='var(--red)'; }
  sfx(iWon ? 'victory' : 'defeat');
  if (reason) reason.textContent=data.reason||'';
  renderTruthTimeline(data.timeline);
  // Cinematic endgame reveal: build cards first, then flip each role in sequence.
  if (grid) {
    grid.innerHTML=(data.players||[]).map((p,i)=>`
      <div class="result-card ${p.role==='parasite'?'parasite':'human'} ${!p.alive?'eliminated':''}" style="animation-delay:${i*0.18}s">
        <div style="width:44px;height:44px;border-radius:50%;background:${playerColor(i)};display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;color:var(--bg);margin:0 auto 8px">${esc(p.name).charAt(0).toUpperCase()}</div>
        <div style="font-size:13px;font-weight:600;margin-bottom:4px">${esc(p.name)}</div>
        <div class="result-role-badge ${p.role==='parasite'?'parasite':'human'} role-hidden-badge" id="reveal-badge-${i}">${(p.role||'human').toUpperCase()}</div>
        ${!p.alive?'<div style="font-size:20px;margin-top:6px">'+icon('skull',20)+'</div>':''}
      </div>`).join('');
    (data.players||[]).forEach((p,i)=>{
      setTimeout(()=>{
        const b=document.getElementById('reveal-badge-'+i);
        if (b) { b.classList.remove('role-hidden-badge'); b.classList.add('role-revealed-badge'); }
        if (p.role==='parasite') sfx('roleParasite');
      }, 400 + i*180);
    });
  }
});

function returnToLobby() {
  clearSession(); location.reload();
}

let _actionPickerReturnFocus = null;

function getFocusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.hidden && el.getAttribute('aria-hidden') !== 'true');
}

function trapFocus(container, event) {
  if (event.key !== 'Tab') return false;
  const focusable = getFocusableElements(container);
  if (!focusable.length) { event.preventDefault(); container.focus?.(); return true; }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first.focus();
  }
  return true;
}

function closeActionPicker(restoreFocus = true) {
  const picker = document.querySelector('.action-picker-overlay');
  if (!picker) return false;
  picker.remove();
  if (restoreFocus && _actionPickerReturnFocus?.isConnected) _actionPickerReturnFocus.focus();
  _actionPickerReturnFocus = null;
  return true;
}

function openActionPicker({ title, description = '', tone = 'accent', options = [], onSelect }) {
  closeActionPicker(false);
  _actionPickerReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const overlay = document.createElement('div');
  overlay.className = 'action-picker-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'action-picker-title');

  const dialog = document.createElement('div');
  dialog.className = 'action-picker-dialog';
  dialog.dataset.tone = tone;

  const header = document.createElement('div');
  header.className = 'action-picker-header';
  const heading = document.createElement('h2');
  heading.id = 'action-picker-title';
  heading.textContent = title;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'btn-icon action-picker-close';
  closeButton.setAttribute('aria-label', `Close ${title}`);
  closeButton.innerHTML = icon('cross', 18);
  closeButton.addEventListener('click', () => closeActionPicker());
  header.append(heading, closeButton);
  dialog.appendChild(header);

  if (description) {
    const copy = document.createElement('p');
    copy.className = 'action-picker-description';
    copy.textContent = description;
    dialog.appendChild(copy);
  }

  const optionList = document.createElement('div');
  optionList.className = 'action-picker-options';
  options.forEach(option => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action-picker-option';
    if (option.color) {
      const dot = document.createElement('span');
      dot.className = 'action-picker-dot';
      dot.style.background = option.color;
      button.appendChild(dot);
    } else if (option.iconHtml) {
      const lead = document.createElement('span');
      lead.className = 'action-picker-icon';
      lead.innerHTML = option.iconHtml;
      button.appendChild(lead);
    }
    const label = document.createElement('span');
    label.className = 'action-picker-label';
    label.textContent = option.label;
    button.appendChild(label);
    if (option.meta) {
      const meta = document.createElement('span');
      meta.className = 'action-picker-meta';
      meta.textContent = option.meta;
      button.appendChild(meta);
    }
    button.addEventListener('click', () => {
      closeActionPicker();
      onSelect?.(option);
    });
    optionList.appendChild(button);
  });
  dialog.appendChild(optionList);
  overlay.appendChild(dialog);
  overlay.addEventListener('pointerdown', event => {
    if (event.target === overlay) closeActionPicker();
  });
  document.body.appendChild(overlay);
  requestAnimationFrame(() => optionList.querySelector('button')?.focus() || closeButton.focus());
}

function useCamera() {
  if (G.role !== 'human' || !G.isAlive || G.currentRoom !== 'Security' || G.cameraCooldown > 0) return;
  openActionPicker({
    title: 'Security cameras', description: 'Select a room to monitor',
    options: ALL_ROOMS.map(room => ({ id: room, label: room, iconHtml: ROOM_ICONS[room], meta: room === G.currentRoom ? 'Current' : '' })),
    onSelect: option => doCamera(option.id),
  });
}

window.doCamera = function(room) {
  sfx('click');
  socket.emit('use_camera', { roomId: G.roomId, playerId: G.playerId, targetRoom: room });
};

function cleanBody() {
  if (G.role !== 'parasite' || G.variant !== 'janitor' || !G.isAlive) return;
  const bodies = G.visibleBodies.filter(b => b.room === G.currentRoom && !b.reported);
  if (!bodies.length) { toast('No bodies to clean here', 'warning'); return; }
  sfx('click');
  socket.emit('clean_body', { roomId: G.roomId, playerId: G.playerId, bodyId: bodies[0].bodyId });
}

const EVENT_ICONS = {
  task: 'tasks', kill: 'skull', report: 'report', meeting: 'bell', vote: 'ballot',
  sabotage: 'sabotage', cleanup: 'clean', camera: 'camera', start: 'gamepad',
  vent: 'vent', inspect: 'inspect', protect: 'protect', save: 'protect', evidence: 'report',
};

function formatEventTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function addClueEvent(type, text, elapsed) {
  const clue = { type: type || 'evidence', text: String(text || 'Unknown clue'), t: Number.isFinite(Number(elapsed)) ? Number(elapsed) : null };
  const previous = G.clueEvents[G.clueEvents.length - 1];
  if (previous && previous.type === clue.type && previous.text === clue.text && previous.t === clue.t) return;
  G.clueEvents.push(clue);
  if (G.clueEvents.length > 12) G.clueEvents.shift();
  renderClueFeed(); saveGameState();
}

function renderClueFeed() {
  const list = document.getElementById('clue-feed-list');
  const count = document.getElementById('clue-feed-count');
  if (!list) return;
  const clues = G.clueEvents.slice(-12);
  if (count) {
    count.textContent = String(clues.length);
    count.setAttribute('aria-label', `${clues.length} clue${clues.length === 1 ? '' : 's'}`);
  }
  if (!clues.length) {
    list.innerHTML = '<p class="clue-feed-empty">No evidence collected</p>';
    return;
  }
  list.innerHTML = clues.map(clue => `
    <div class="clue-feed-item" data-type="${esc(clue.type)}">
      <span class="clue-feed-icon" aria-hidden="true">${icon(EVENT_ICONS[clue.type] || 'inspect', 12)}</span>
      <span class="clue-feed-copy">${esc(clue.text)}</span>
      ${clue.t === null ? '' : `<time class="clue-feed-time">${formatEventTime(clue.t)}</time>`}
    </div>`).join('');
  list.scrollTop = list.scrollHeight;
}

function renderTruthTimeline(events) {
  const list = document.getElementById('truth-timeline-list');
  if (!list) return;
  const timeline = Array.isArray(events)
    ? events.filter(event => event && typeof event.text === 'string').slice(-250)
    : [];
  if (!timeline.length) {
    list.innerHTML = '<li class="truth-timeline-empty">No mission events were recorded.</li>';
    return;
  }
  list.innerHTML = timeline.map(event => `
    <li class="truth-timeline-item" data-type="${esc(event.type || 'evidence')}">
      <time class="truth-timeline-time">${formatEventTime(event.t)}</time>
      <span class="truth-timeline-marker" aria-hidden="true">${icon(EVENT_ICONS[event.type] || 'inspect', 12)}</span>
      <span class="truth-timeline-text">${esc(event.text)}</span>
    </li>`).join('');
}

function inspectRoom() {
  if (G.role !== 'human' || G.variant !== 'detective' || !G.isAlive || G.detectiveUsed) return;
  openActionPicker({
    title: 'Inspect room', description: 'Review the most recent movement records',
    options: ALL_ROOMS.map(room => ({ id: room, label: room, iconHtml: ROOM_ICONS[room], meta: room === G.currentRoom ? 'Current' : '' })),
    onSelect: option => doInspect(option.id),
  });
}

window.doInspect = function(room) {
  sfx('click');
  socket.emit('inspect_room', { roomId: G.roomId, playerId: G.playerId, targetRoom: room });
};

function protectPlayer() {
  if (G.role !== 'human' || G.variant !== 'medic' || !G.isAlive || G.medicUsed) return;
  const targets = G.players.filter(p => p.id !== G.playerId && p.isAlive);
  if (!targets.length) { toast('No one to protect', 'warning'); return; }
  if (targets.length === 1) { doProtect(targets[0].id); return; }
  openActionPicker({
    title: 'Protect player', description: 'Shield one living player for this game', tone: 'success',
    options: targets.map((target, index) => ({ id: target.id, label: target.name, color: playerColor(index) })),
    onSelect: option => doProtect(option.id),
  });
}

window.doProtect = function(targetId) {
  sfx('click');
  socket.emit('medic_protect', { roomId: G.roomId, playerId: G.playerId, targetPlayerId: targetId });
};

const ROOM_ICONS={ Lab:icon('lab',20), Reactor:icon('reactor',20), Security:icon('security',20), Storage:icon('storage',20), MedBay:icon('medbay',20), Communications:icon('comms',20) };
const ALL_ROOMS=['Lab','Reactor','Security','Storage','MedBay','Communications'];

function renderStationMap() {
  const map=document.getElementById('station-map');
  if (!map) return;
  map.innerHTML=ALL_ROOMS.map(room=>{
    const isCurrent=room===G.currentRoom;
    const isLocked=!!G.doors[room];
    const here=G.players.filter(p=>p.isAlive&&p.currentRoom===room);
    const bodies=G.visibleBodies.filter(b=>b.room===room);
    const myTask=G.tasks.filter(t=>t.room===room&&!G.completedTasks.includes(t.id)&&!t.isFake).length>0 && G.role==='human'&&G.isAlive;
    const adj=G.map?.adjacency;
    const unreachable=adj&&!isCurrent&&!adj[G.currentRoom]?.includes(room);
    let cls='room-cell';
    if (isCurrent)   cls+=' current';
    if (isLocked)    cls+=' locked';
    if (myTask)      cls+=' has-task';
    if (bodies.length) cls+=' has-body';
    if (unreachable&&!isLocked) cls+=' unreachable';
    const dots=here.map((p,i)=>`<span class="room-player-dot" style="background:${playerColorById(p.id)}" title="${esc(p.name)}"></span>`).join('');
    return `<div class="${cls}" role="button" tabindex="${unreachable||isLocked?-1:0}" aria-label="Room ${room}${isCurrent?' (current)':''}${isLocked?' (locked)':''}" onclick="moveToRoom('${room}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();moveToRoom('${room}')}">
      ${myTask?'<div class="room-task-dot"></div>':''}
      <div class="room-icon">${isLocked?icon('lock',20):ROOM_ICONS[room]}</div>
      <div class="room-name">${room==='Communications'?'Comms':room}</div>
      ${here.length?`<div class="room-players-wrap">${dots}</div>`:''}
      ${bodies.length?'<div class="body-dot">'+icon('skull',14)+'</div>':''}
    </div>`;
  }).join('');
}

function updateHUD() {
  const el=document.getElementById('hud-room-name'); if(el) el.textContent=G.currentRoom;
  const ac=document.getElementById('alive-counter'); if(ac) ac.innerHTML=icon('alive',14)+' '+G.players.filter(p=>p.isAlive!==false).length;
}

function renderActionBar() {
  const reportBtn=document.getElementById('btn-report');
  const killBtn=document.getElementById('btn-kill');
  const meetBtn=document.getElementById('btn-meeting');
  const fixBtn=document.getElementById('btn-fix');
  if (!reportBtn) return;

  const bodiesHere=G.visibleBodies.filter(b=>b.room===G.currentRoom&&!b.reported);
  reportBtn.disabled=!G.isAlive||bodiesHere.length===0;

  const targets=G.players.filter(p=>p.id!==G.playerId&&p.isAlive&&p.currentRoom===G.currentRoom&&!G.teammates.includes(p.id));
  if (killBtn) {
    if (G.role==='parasite'&&G.isAlive) {
      killBtn.classList.remove('hidden');
      killBtn.disabled=G.killCooldown>0||!targets.length;
      const txt=killBtn.querySelector('#kill-btn-text'); if(txt) txt.textContent='Kill';
      updateKillCooldownRing();
    } else killBtn.classList.add('hidden');
  }
  if (meetBtn) meetBtn.disabled=!G.isAlive;

  const FIX_LOC={ lights:'Lab', reactor:'Reactor', doors:'Security', comms:'Communications' };
  const canFix=G.activeSabotage&&G.isAlive&&G.currentRoom===FIX_LOC[G.activeSabotage.type];
  if (fixBtn) { fixBtn.disabled=!canFix; const ft=fixBtn.querySelector('#fix-btn-text'); if(ft) ft.textContent=G.activeSabotage?`Fix ${G.activeSabotage.name}`:'Fix'; }
  reportBtn.title = !G.isAlive ? 'Ghosts cannot report bodies' : bodiesHere.length ? 'Report the body in this room' : 'No body in this room';
  if (meetBtn) meetBtn.title = G.isAlive ? 'Call an emergency meeting' : 'Ghosts cannot call meetings';
  if (fixBtn) fixBtn.title = !G.activeSabotage ? 'No active sabotage' : canFix ? `Repair ${G.activeSabotage.name}` : `Go to ${FIX_LOC[G.activeSabotage.type]} to repair`;

  let sabBtn=document.getElementById('btn-sabotage');
  if (G.role==='parasite'&&G.isAlive) {
    if (!sabBtn) {
      sabBtn=document.createElement('button');
      sabBtn.id='btn-sabotage'; sabBtn.className='action-btn action-btn-danger'; sabBtn.onclick=openSabotagePanel;
      sabBtn.setAttribute('aria-controls', 'sabotage-panel');
      sabBtn.setAttribute('aria-expanded', 'false');
      document.getElementById('action-controls')?.appendChild(sabBtn);
    }
    sabBtn.innerHTML = icon('sabotage',16)+' Sabotage'; sabBtn.disabled=!!G.activeSabotage;
  } else sabBtn?.remove();

  let ventBtn=document.getElementById('btn-vent');
  if (G.role==='parasite'&&G.isAlive&&G.map?.vents) {
    const vents=(G.map.vents||[]).filter(v=>v.a===G.currentRoom||v.b===G.currentRoom);
    if (vents.length) {
      if (!ventBtn) {
        ventBtn=document.createElement('button');
        ventBtn.id='btn-vent'; ventBtn.className='action-btn action-btn-purple'; ventBtn.innerHTML=icon('vent',16)+' Vent';
        ventBtn.onclick=()=>{
          const dest=vents.length===1?(vents[0].a===G.currentRoom?vents[0].b:vents[0].a):null;
          if (dest) socket.emit('vent_move',{roomId:G.roomId,playerId:G.playerId,targetRoom:dest});
          else { const d=vents.map(v=>v.a===G.currentRoom?v.b:v.a); toast(`Vent to: ${d.join(' or ')}`,'info'); }
        };
        document.getElementById('action-controls')?.appendChild(ventBtn);
      }
    } else ventBtn?.remove();
  } else ventBtn?.remove();

  let camBtn = document.getElementById('btn-camera');
  if (G.role === 'human' && G.isAlive && G.currentRoom === 'Security') {
    if (!camBtn) {
      camBtn = document.createElement('button');
      camBtn.id = 'btn-camera'; camBtn.className = 'action-btn action-btn-cyan'; camBtn.innerHTML = icon('camera',16)+' Cameras';
      camBtn.onclick = useCamera;
      document.getElementById('action-controls')?.appendChild(camBtn);
    }
    camBtn.classList.remove('hidden');
    camBtn.disabled = G.cameraCooldown > 0;
    camBtn.innerHTML = icon('camera',16) + (G.cameraCooldown > 0 ? ` ${G.cameraCooldown}s` : ' Cameras');
    camBtn.title = G.cameraCooldown > 0 ? `Cameras recharge in ${G.cameraCooldown} seconds` : 'Monitor recent room activity';
  } else camBtn?.remove();

  let cleanBtn = document.getElementById('btn-clean');
  if (G.role === 'parasite' && G.variant === 'janitor' && G.isAlive) {
    const bodiesHere = G.visibleBodies.filter(b => b.room === G.currentRoom && !b.reported);
    if (!cleanBtn) {
      cleanBtn = document.createElement('button');
      cleanBtn.id = 'btn-clean'; cleanBtn.className = 'action-btn action-btn-clean'; cleanBtn.innerHTML = icon('clean',16)+' Clean';
      cleanBtn.onclick = cleanBody;
      document.getElementById('action-controls')?.appendChild(cleanBtn);
    }
    cleanBtn.classList.remove('hidden');
    cleanBtn.disabled = !bodiesHere.length || G.janitorUsed;
    cleanBtn.innerHTML = icon('clean',16) + (G.janitorUsed ? ' Used' : ' Clean');
  } else cleanBtn?.remove();

  let protectBtn = document.getElementById('btn-protect');
  if (G.role === 'human' && G.variant === 'medic' && G.isAlive) {
    if (!protectBtn) {
      protectBtn = document.createElement('button');
      protectBtn.id = 'btn-protect'; protectBtn.className = 'action-btn action-btn-protect'; protectBtn.innerHTML = icon('protect',16)+' Protect';
      protectBtn.onclick = protectPlayer;
      document.getElementById('action-controls')?.appendChild(protectBtn);
    }
    protectBtn.classList.remove('hidden');
    protectBtn.disabled = G.medicUsed;
    protectBtn.innerHTML = icon('protect',16) + (G.medicUsed ? ' Used' : ' Protect');
    protectBtn.title = G.medicUsed ? 'Protection already used this game' : 'Protect one living player';
  } else protectBtn?.remove();

  let inspectBtn = document.getElementById('btn-inspect');
  if (G.role === 'human' && G.variant === 'detective' && G.isAlive) {
    if (!inspectBtn) {
      inspectBtn = document.createElement('button');
      inspectBtn.id = 'btn-inspect'; inspectBtn.className = 'action-btn action-btn-inspect'; inspectBtn.innerHTML = icon('inspect',16)+' Inspect';
      inspectBtn.onclick = inspectRoom;
      document.getElementById('action-controls')?.appendChild(inspectBtn);
    }
    inspectBtn.classList.remove('hidden');
    inspectBtn.disabled = G.detectiveUsed;
    inspectBtn.innerHTML = icon('inspect',16) + (G.detectiveUsed ? ' Used' : ' Inspect');
    inspectBtn.title = G.detectiveUsed ? 'Inspection already used this game' : 'Inspect recent room activity';
  } else inspectBtn?.remove();

  updateActionGuidance({ bodiesHere, targets, canFix, fixLocation: G.activeSabotage ? FIX_LOC[G.activeSabotage.type] : null });
}

function updateActionGuidance({ bodiesHere = [], targets = [], canFix = false, fixLocation = null } = {}) {
  const guide = document.getElementById('action-guidance');
  const text = document.getElementById('action-guidance-text');
  if (!guide || !text) return;
  let message = 'Select an adjacent room to move';
  let tone = 'neutral';
  const taskHere = G.tasks.find(task => task.room === G.currentRoom && !task.isFake && !G.completedTasks.includes(task.id));
  const nextTask = G.tasks.find(task => !task.isFake && !G.completedTasks.includes(task.id));
  if (!G.isAlive) {
    message = G.role === 'human' && nextTask ? `Ghost task: ${nextTask.name} in ${nextTask.room}` : 'Ghost mode: observe and use dead chat';
  } else if (G.activeSabotage) {
    message = canFix ? `Repair ${G.activeSabotage.name} now` : `Sabotage active: reach ${fixLocation}`;
    tone = 'danger';
  } else if (bodiesHere.length) {
    message = 'Body detected here: report it';
    tone = 'danger';
  } else if (G.role === 'parasite' && targets.length) {
    message = G.killCooldown > 0 ? `Target nearby: kill ready in ${Math.ceil(G.killCooldown)}s` : 'Target in range';
    tone = 'danger';
  } else if (taskHere) {
    message = `Task ready: ${taskHere.name}`;
    tone = 'success';
  } else if (nextTask) {
    message = `Next task: ${nextTask.room}`;
    tone = 'success';
  }
  text.textContent = message;
  guide.dataset.tone = tone;
}

socket.on('vent_completed', (data) => {
  G.currentRoom=data.room; const me=G.players.find(p=>p.id===G.playerId); if(me) me.currentRoom=data.room;
  toast('Vented!','success'); renderStationMap(); updateHUD(); updateTaskPanel(); renderActionBar();
  saveGameState();
});
socket.on('vent_disturbance', (data) => {
  const message = `Vent disturbance detected in ${data.room}`;
  toast(message, 'warning');
  addClueEvent('vent', message, data.t);
});

function updatePlayersPanel() {
  const el=document.getElementById('panel-players'); if(!el) return;
  el.innerHTML=G.players.map((p,i)=>`
    <div class="player-list-item${p.isAlive===false?' dead':''}">
      <span class="player-dot" style="background:${playerColor(i)}"></span>
      <span class="player-list-name">${esc(p.name)}${p.id===G.playerId?' <small>(you)</small>':''}</span>
      <span class="player-list-room">${p.isAlive===false?icon('skull',14):(p.currentRoom||'')}</span>
    </div>`).join('');
}

function updateSabotageBanner() {
  const b=document.getElementById('sabotage-banner');
  const t=document.getElementById('sabotage-text');
  if (!b) return;
  if (G.activeSabotage) {
    b.classList.remove('hidden');
    const LOC={ lights:'Lab', reactor:'Reactor', doors:'Security', comms:'Communications' };
    if(t) t.innerHTML=icon('sabotage',14)+' '+esc(G.activeSabotage.name)+' - Fix at '+esc(LOC[G.activeSabotage.type]);
  } else { b.classList.add('hidden'); stopReactorCountdown(); }
}

function initDeadOverlay() {
  let d=document.querySelector('.dead-overlay');
  if (!G.isAlive&&!d) { d=document.createElement('div'); d.className='dead-overlay'; document.body.appendChild(d); }
  if (G.isAlive&&d)   d.remove();
  if (!document.querySelector('.lights-out-overlay')) { const lo=document.createElement('div'); lo.className='lights-out-overlay'; document.body.appendChild(lo); }
  if (!document.querySelector('.comms-glitch-overlay')) { const cg=document.createElement('div'); cg.className='comms-glitch-overlay'; document.body.appendChild(cg); }
  updateGhostBanner();
}

// Ghost-state guidance banner so dead players understand what they can do.
function updateGhostBanner() {
  let el=document.getElementById('ghost-banner');
  const show=!G.isAlive && G.phase==='gameplay';
  const onGame=document.getElementById('screen-game')?.classList.contains('active');
  if (show && onGame) {
    if (!el) {
      el=document.createElement('div'); el.id='ghost-banner'; el.className='ghost-banner';
      el.innerHTML='<div class="ghost-chip">'+icon('skull',16)+' YOU ARE A GHOST</div>'+
        '<div class="ghost-sub">'+(G.role==='parasite'
          ? 'Observe - Chat with the dead (C) - Cannot move, kill or sabotage'
          : 'Finish tasks (your panel still works) - Chat with the dead (C) - Cannot move/report')+'</div>';
      (document.querySelector('#screen-game .hud-top') || document.getElementById('screen-game'))?.appendChild(el);
    }
  } else if (el) el.remove();
}

/* Movement progress indicator */
function showMoveProgress() {
  let el = document.getElementById('move-progress');
  if (!el) {
    el = document.createElement('div'); el.id='move-progress'; el.className='move-progress';
    el.innerHTML = '<div class="move-progress-fill" id="move-progress-fill"></div><span class="move-progress-label">MOVING...</span>';
    (document.querySelector('#screen-game .station-wrap') || document.getElementById('screen-game'))?.appendChild(el);
  }
  el.style.display='flex';
  const fill=document.getElementById('move-progress-fill');
  if (fill) fill.style.width='0%';
}
function updateMoveProgress(pct) {
  const el=document.getElementById('move-progress'); if(!el||el.style.display==='none') return;
  if (typeof pct!=='number') return;
  const fill=document.getElementById('move-progress-fill');
  if (fill) fill.style.width=Math.max(4,Math.min(100,pct))+'%';
}
function hideMoveProgress() {
  const fill=document.getElementById('move-progress-fill');
  if (fill) fill.style.width='100%';
  setTimeout(()=>{const el=document.getElementById('move-progress'); if(el) el.style.display='none';},180);
}

function startReactorCountdown(duration) {
  const el=document.getElementById('reactor-countdown'); if(!el) return;
  el.classList.remove('hidden');
  let t=Math.ceil(duration/1000); el.innerHTML=icon('radioactive',14)+' <span id="reactor-countdown-num">'+t+'</span>s';
  G.reactorCountdownInterval=setInterval(()=>{ t--; const num=document.getElementById('reactor-countdown-num'); if(num) num.textContent=t; if(t<=0) stopReactorCountdown(); },1000);
}
function stopReactorCountdown() {
  if(G.reactorCountdownInterval){clearInterval(G.reactorCountdownInterval);G.reactorCountdownInterval=null;}
  document.getElementById('reactor-countdown')?.classList.add('hidden');
  window.ParasiteAudio?.sfx?.stopReactorLoop?.();
}

function clearMeetingTimers() {
  if(G.meetingTimer){clearInterval(G.meetingTimer);G.meetingTimer=null;}
  if(G.votingTimer){clearInterval(G.votingTimer);G.votingTimer=null;}
  if(G.resultsTimer){clearInterval(G.resultsTimer);G.resultsTimer=null;}
}

const SESS_KEY='parasite_session_v4';
const GAME_STATE_KEY='parasite_game_state_v1';

function saveSession() {
  try {
    const data = {
      roomId: G.roomId, playerId: G.playerId, playerName: G.playerName,
      role: G.role, variant: G.variant, phase: G.phase,
      currentRoom: G.currentRoom, isHost: G.isHost,
    };
    localStorage.setItem(SESS_KEY, JSON.stringify(data));
  } catch(e) {}
}

function saveGameState() {
  try {
    const data = {
      playerId: G.playerId, playerName: G.playerName, roomId: G.roomId,
      role: G.role, variant: G.variant, isAlive: G.isAlive, isHost: G.isHost,
      currentRoom: G.currentRoom, tasks: G.tasks, completedTasks: G.completedTasks,
      players: G.players, doors: G.doors, activeSabotage: G.activeSabotage,
      taskProgress: G.taskProgress, killCooldownMax: G.killCooldownMax,
      killCooldown: G.killCooldown,
      hasVoted: G.hasVoted, teammates: G.teammates, phase: G.phase,
      map: G.map, medicUsed: G.medicUsed, detectiveUsed: G.detectiveUsed,
      janitorUsed: G.janitorUsed, cameraCooldown: G.cameraCooldown,
      visibleBodies: G.visibleBodies, clueEvents: G.clueEvents || [],
    };
    localStorage.setItem(GAME_STATE_KEY, JSON.stringify(data));
  } catch(e) {}
}

function restoreGameState() {
  try {
    const raw = localStorage.getItem(GAME_STATE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data && data.roomId && data.playerId) return data;
  } catch(e) {}
  return null;
}

function clearSession() {
  try {
    localStorage.removeItem(SESS_KEY);
    localStorage.removeItem(GAME_STATE_KEY);
  } catch(e) {}
}

function resetClientSession() {
  if (_gameExitTimer) clearTimeout(_gameExitTimer);
  _gameExitTimer = null;
  _gameExitPending = false;
  setGameExitPending(false);
  closeGameExitDialog(true, false);
  clearSession();
  resetTaskSession();
  clearMeetingTimers();
  clearAllSabotageFx();
  stopCameraCooldown();
  if (G.killCooldownTimer) clearInterval(G.killCooldownTimer);
  G.killCooldownTimer = null;
  Object.values(G.bodyDecayTimers).forEach(clearTimeout);
  if (pendingChatTimer) clearTimeout(pendingChatTimer);
  pendingChatTimer = null;
  pendingChatMessage = null;
  chatUnreadCount = 0;
  syncChatBadge();
  Object.assign(G, {
    playerId: null, playerName: null, roomId: null, role: null, variant: null,
    isAlive: true, isHost: false, currentRoom: 'Lab', tasks: [], completedTasks: [],
    players: [], teammates: [], doors: {}, activeSabotage: null,
    taskProgress: { total: 0, completed: 0, percent: 0 }, visibleBodies: [],
    killCooldown: 0, killCooldownMax: 45, hasVoted: false, votePending: false,
    votedFor: null, votingPlayers: [], phase: 'lobby', map: null,
    medicUsed: false, detectiveUsed: false, janitorUsed: false, cameraCooldown: 0,
    pendingTaskId: null, activeTaskId: null, activeTaskProgress: 0,
    taskStartTimer: null, taskCompletionPending: false, taskCancelPending: false,
    clueEvents: [], bodyDecayTimers: {},
  });
  updateChatConnectionState();
}

function showReconnecting() {
  const el = document.getElementById('reconnecting-overlay');
  if (el) el.classList.remove('hidden');
}
function hideReconnecting() {
  const el = document.getElementById('reconnecting-overlay');
  if (el) el.classList.add('hidden');
}

let reconnectAttempts = 0;
socket.on('connect', () => {
  hideReconnecting();
  reconnectAttempts = 0;
  updateChatConnectionState();
  try{
    const s=JSON.parse(localStorage.getItem(SESS_KEY)||'null');
    if(s?.roomId&&s?.playerId) socket.emit('attempt_reconnect',{roomId:s.roomId,playerId:s.playerId});
  }catch(e){}
});

socket.on('reconnect_success', (d) => {
  hideReconnecting();
  Object.assign(G,{playerId:d.playerId,roomId:d.roomId,role:d.role,variant:d.variant,
    isAlive:!!d.isAlive,currentRoom:d.currentRoom||'Lab',tasks:d.tasks||[],
    completedTasks:d.completedTasks||[],players:d.players||[],phase:d.phase,
    teammates:d.parasiteIds||[],doors:d.doors||{},activeSabotage:d.activeSabotage||null,
    killCooldown:0,hasVoted:false,map:d.map||G.map,
    medicUsed:!!d.abilityUsed?.medic,detectiveUsed:!!d.abilityUsed?.detective,
    janitorUsed:!!d.abilityUsed?.janitor,
    clueEvents:G.clueEvents||[]});
  G.isHost=d.hostId===d.playerId;
  if (G.role==='parasite' && G.isAlive) {
    G.killCooldownMax = d.killCooldownMax || G.killCooldownMax || 45;
  }
  startCameraCooldown(d.cameraCooldownRemaining || 0);
  recalcProgress();
  saveSession();
  saveGameState();
  toast('Reconnected!','success');
  const el=document.getElementById('lobby-room-code'); if(el) el.textContent=d.roomId;
  if(d.phase==='lobby'){showScreen('screen-lobby');updateLobbyControls();renderLobby();}
  else if(d.phase==='gameplay'){showScreen('screen-game');renderStationMap();updateHUD();updateTaskPanel();updateTaskBar();renderActionBar();updateSabotageBanner();initDeadOverlay();renderClueFeed();}
  else if (d.phase==='meeting') {
    const meeting = d.meeting || {};
    G.hasVoted=false; G.votePending=false; G.votedFor=null;
    const title=document.getElementById('meeting-title');
    const sub=document.getElementById('meeting-sub');
    if (title) title.innerHTML = meeting.reason==='body_reported' ? `${icon('report',18)} Body Reported` : `${icon('bell',18)} Emergency Meeting`;
    if (sub) sub.textContent = meeting.reason==='body_reported'
      ? `${meeting.callerName || 'A player'} reported a body`
      : `Called by ${meeting.callerName || 'a crew member'}`;
    document.getElementById('meeting-messages')?.replaceChildren();
    renderMeetingPreview();
    showScreen('screen-meeting');
    startCountdown('meeting-timer', meeting.remainingMs ?? meeting.duration ?? 30000);
    renderClueFeed();
  } else if (d.phase==='voting') {
    const voting = d.voting || {};
    G.votingPlayers = voting.players || G.players.filter(player => player.isAlive !== false);
    G.hasVoted = !!voting.hasVoted; G.votePending=false; G.votedFor=null;
    showScreen('screen-voting');
    renderVoteGrid(G.votingPlayers);
    updateVoteProgress(voting.votedCount, voting.totalAlive || G.votingPlayers.length);
    updateVoteSelectionStatus(G.hasVoted ? 'Vote locked' : G.isAlive ? 'Select one player or skip' : 'Spectating the vote');
    startCountdown('voting-timer', voting.remainingMs ?? voting.duration ?? 20000);
    renderClueFeed();
  }
  else if(d.phase==='results'){showScreen('screen-results');}
  else showScreen('screen-lobby');
  updateChatConnectionState();
});

socket.on('reconnect_failed', (d) => {
  hideReconnecting();
  console.warn('[RECONNECT] failed:', d?.reason);
  const terminalReconnectFailure = d?.reason === 'Room no longer exists' || d?.reason === 'Session expired';
  if (terminalReconnectFailure || reconnectAttempts >= 3) {
    resetClientSession();
    showScreen('screen-landing');
    toast(terminalReconnectFailure ? 'This session has ended.' : 'Could not reconnect. Session lost.', 'error', 8000);
    return;
  }
  reconnectAttempts++;
  toast('Reconnect attempt ' + reconnectAttempts + '/3 failed, retrying...', 'error', 3000);
  setTimeout(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SESS_KEY) || 'null');
      if (s?.roomId && s?.playerId) socket.emit('attempt_reconnect', { roomId: s.roomId, playerId: s.playerId });
    } catch (e) {}
  }, 1500);
});
socket.on('disconnect', () => {
  reconnectAttempts++;
  showReconnecting();
  updateChatConnectionState();
  if (reconnectAttempts > 5) {
    toast('Connection lost. Refresh to try again.','error',10000);
  }
});
socket.on('error', (d) => {
  if (d?.context === 'exit_game') {
    if (_gameExitTimer) clearTimeout(_gameExitTimer);
    _gameExitTimer = null;
    _gameExitPending = false;
    setGameExitPending(false);
    requestAnimationFrame(() => document.getElementById('btn-confirm-game-exit')?.focus());
  }
  failPendingChatMessage(d);
  if (G.phase==='voting'&&G.votePending) {
    G.votePending=false; G.votedFor=null;
    renderVoteGrid(G.votingPlayers);
    updateVoteSelectionStatus('Vote failed - choose again');
  }
  toast(d.message||'Error','error');
});

function isTyping() {
  const ae = document.activeElement;
  return Boolean(ae && (
    ae.tagName === 'INPUT' ||
    ae.tagName === 'TEXTAREA' ||
    ae.tagName === 'SELECT' ||
    ae.isContentEditable ||
    ae.closest?.('.custom-select')
  ));
}

document.addEventListener('keydown', e => {
  const picker = document.querySelector('.action-picker-overlay');
  const minigame = document.getElementById('minigame-modal');
  const gameExitDialog = document.getElementById('game-exit-dialog');
  const isGameExitOpen = !!gameExitDialog && !gameExitDialog.classList.contains('hidden');
  if (e.key === 'Tab') {
    if (isGameExitOpen) { trapFocus(gameExitDialog, e); return; }
    if (picker) { trapFocus(picker, e); return; }
    if (minigame && !minigame.classList.contains('hidden')) { trapFocus(minigame, e); return; }
  }
  if (e.defaultPrevented) return;
  if (e.key==='Escape') {
    e.preventDefault();
    if (isGameExitOpen) { closeGameExitDialog(); return; }
    if (closeActionPicker()) return;
    if (minigame && !minigame.classList.contains('hidden')) { cancelMinigame(); return; }
    if (closeSabotagePanel()) return;
    closeGamePanel(); setChatOpen(false);
    return;
  }
  if (isGameExitOpen || picker || (minigame && !minigame.classList.contains('hidden'))) return;
  if (e.key==='Enter') {
    if (document.activeElement?.id==='chat-input') { e.preventDefault(); sendChat(e); }
    else if (document.activeElement?.id==='meeting-chat-input') { e.preventDefault(); sendMeetingChat(); }
    else if (document.activeElement?.id==='join-code')     joinRoom();
    else if (document.activeElement?.id==='join-name')     joinRoom();
    else if (document.activeElement?.id==='create-name')   createRoom();
  }
  // Single-key shortcuts only when not typing into a field.
  if (!isTyping() && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k==='m') toggleMute();
    else if (k==='t' && G.phase==='gameplay') switchPanel('tasks');
    else if (k==='p' && G.phase==='gameplay') switchPanel('players');
    else if (k==='c' && G.phase==='gameplay') toggleChat();
  }
});

/* Init */
(function initClient() {
  const savedState = restoreGameState();
  if (savedState && savedState.roomId && savedState.playerId) {
    Object.assign(G, savedState);
    G.killCooldown = savedState.killCooldown || 0;
    G.killCooldownTimer = null;
    G.cameraCooldownTimer = null;
    G.reactorCountdownInterval = null;
    G.meetingTimer = null;
    G.bodyDecayTimers = {};
    G.clueEvents = savedState.clueEvents || savedState.tickerEvents || [];
    G.medicUsed = !!savedState.medicUsed;
    G.detectiveUsed = !!savedState.detectiveUsed;
    G.janitorUsed = !!savedState.janitorUsed;
    G.cameraCooldown = Math.max(0, Number(savedState.cameraCooldown) || 0);
    recalcProgress();
    if (G.phase === 'gameplay') {
      startCameraCooldown(G.cameraCooldown);
      showScreen('screen-game');
      renderStationMap();
      updateHUD();
      updateTaskPanel();
      updateTaskBar();
      renderActionBar();
      updateSabotageBanner();
      initDeadOverlay();
      renderClueFeed();
    } else if (G.phase === 'meeting' || G.phase === 'voting') {
      showScreen('screen-' + G.phase);
      renderClueFeed();
    } else if (G.phase === 'results') {
      showScreen('screen-results');
    } else if (G.phase === 'lobby') {
      showScreen('screen-lobby');
      const el = document.getElementById('lobby-room-code'); if (el) el.textContent = G.roomId;
      updateLobbyControls();
      renderLobby();
    }
  }

  function ready() {
    syncMuteIcons(); syncVolumeUI(); syncReducedAudioUI();
    const track = document.getElementById('volume-track');
    if (track) {
      function volumeFromEvent(e) {
        const rect = track.getBoundingClientRect();
        if (!Number.isFinite(rect.width) || rect.width <= 0) return null;
        const clientX = Number.isFinite(e.clientX) ? e.clientX : e.touches?.[0]?.clientX;
        if (!Number.isFinite(clientX)) return null;
        const x = clientX - rect.left;
        return Math.max(0, Math.min(1, x / rect.width));
      }
      track.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        setVolumeFromEvent(e);
        const onMove = (ev) => { ev.preventDefault(); setVolumeFromEvent(ev); };
        const onUp = () => { document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
      });
      function setVolumeFromEvent(e) {
        const volume = volumeFromEvent(e);
        if (volume !== null) setVolumeFromUI(volume);
      }
      track.addEventListener('keydown', (e) => {
        const current = Number(window.ParasiteAudio?.getVolume?.());
        const volume = Number.isFinite(current) ? current : 0.6;
        let next = volume;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next += 0.05;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next -= 0.05;
        else if (e.key === 'PageUp') next += 0.1;
        else if (e.key === 'PageDown') next -= 0.1;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = 1;
        else return;
        e.preventDefault();
        setVolumeFromUI(next);
      });
    }
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    reducedMotion?.addEventListener?.('change', syncReducedAudioUI);
    let _selectIdSeq = 0;
    document.querySelectorAll('.custom-select').forEach(sel => {
      const input = sel.querySelector('input[type="hidden"]');
      const trigger = sel.querySelector('.select-trigger');
      const dropdown = sel.querySelector('.select-dropdown');
      const valueEl = sel.querySelector('.select-value');
      const options = Array.from(sel.querySelectorAll('.select-option'));
      const saved = sel.dataset.value || input?.value;

      // Wire up full combobox/listbox ARIA pattern for keyboard + screen reader support.
      const uid = `csel-${++_selectIdSeq}`;
      const listboxId = dropdown.id || `${uid}-listbox`;
      dropdown.id = listboxId;
      dropdown.setAttribute('role', 'listbox');
      trigger.setAttribute('role', 'combobox');
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-controls', listboxId);
      const label = sel.closest('.setting-row')?.querySelector('label');
      if (label) {
        if (!label.id) label.id = `${uid}-label`;
        trigger.setAttribute('aria-labelledby', label.id);
      }

      let activeIndex = Math.max(0, options.findIndex(o => o.dataset.value === saved));

      function setActiveOption(idx) {
        activeIndex = Math.max(0, Math.min(options.length - 1, idx));
        options.forEach((o, i) => {
          o.classList.toggle('option-active', i === activeIndex);
          o.setAttribute('tabindex', '-1');
        });
        trigger.setAttribute('aria-activedescendant', options[activeIndex]?.id || '');
      }

      function openDropdown() {
        document.querySelectorAll('.custom-select.open').forEach(s => { if (s !== sel) closeDropdownFor(s); });
        sel.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        setActiveOption(activeIndex);
      }
      function closeDropdown({ refocusTrigger = false } = {}) {
        sel.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        if (refocusTrigger) trigger.focus();
      }
      function closeDropdownFor(s) {
        s.classList.remove('open');
        s.querySelector('.select-trigger')?.setAttribute('aria-expanded', 'false');
      }

      function selectOption(opt, { moveFocus = true } = {}) {
        options.forEach(o => { o.classList.remove('selected'); o.setAttribute('aria-selected', 'false'); });
        opt.classList.add('selected');
        opt.setAttribute('aria-selected', 'true');
        setActiveOption(options.indexOf(opt));
        valueEl.textContent = opt.textContent;
        if (input) input.value = opt.dataset.value;
        sel.dataset.value = opt.dataset.value;
        closeDropdown({ refocusTrigger: moveFocus });
        sfx('click');
      }

      options.forEach((o, i) => {
        o.id = o.id || `${uid}-opt-${i}`;
        o.setAttribute('role', 'option');
        o.setAttribute('tabindex', '-1');
        const isSelected = o.dataset.value === saved;
        o.classList.toggle('selected', isSelected);
        o.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        o.addEventListener('click', () => selectOption(o));
      });

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sel.classList.contains('open')) closeDropdown();
        else openDropdown();
      });
      trigger.addEventListener('keydown', (e) => {
        const open = sel.classList.contains('open');
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (open) setActiveOption(activeIndex + 1);
          else openDropdown();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (open) setActiveOption(activeIndex - 1);
          else openDropdown();
        } else if (e.key === 'Home' && open) {
          e.preventDefault();
          setActiveOption(0);
        } else if (e.key === 'End' && open) {
          e.preventDefault();
          setActiveOption(options.length - 1);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (open) selectOption(options[activeIndex]);
          else openDropdown();
        } else if (e.key === 'Escape') {
          if (open) {
            e.preventDefault();
            closeDropdown({ refocusTrigger: true });
          }
        } else if (e.key === 'Tab' && open) {
          closeDropdown();
        }
      });
    });
    document.addEventListener('click', () => {
      document.querySelectorAll('.custom-select.open').forEach(s => {
        s.classList.remove('open');
        s.querySelector('.select-trigger')?.setAttribute('aria-expanded', 'false');
      });
    });
    document.getElementById('minigame-modal')?.addEventListener('pointerdown', event => {
      if (event.target === event.currentTarget) cancelMinigame();
    });
    window.addEventListener('resize', () => {
      const panel = document.getElementById('side-panel');
      if (!isMobileGameLayout()) {
        panel?.classList.remove('open');
        if (panel) panel.setAttribute('aria-hidden', 'false');
        document.getElementById('mobile-panel-backdrop')?.classList.add('hidden');
      } else if (!panel?.classList.contains('open')) {
        panel?.setAttribute('aria-hidden', 'true');
      }
    });
    // Click SFX on all non-disabled buttons to make the UI feel responsive.
    document.addEventListener('pointerdown', (e) => {
      const b = e.target.closest && e.target.closest('button, .btn, .room-cell, .task-item, .vote-card, .sab-btn');
      if (b && !b.disabled) sfx('click');
    }, { passive: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
