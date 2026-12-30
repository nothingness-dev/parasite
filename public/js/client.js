const socket = io();
const crewRequests=new Map();
const loading = window.GameLoading;

function setHabitatTheme(value) {
  const palettes = { abyss: '#060b16', spore: '#181e18', cinder: '#211a1c' };
  const theme = Object.hasOwn(palettes, value) ? value : 'abyss';
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palettes[theme]);
  const select = document.getElementById('theme-select');
  if (select) select.value = theme;
  try { localStorage.setItem('parasite_habitat_theme', theme); } catch (_) {}
}
try { setHabitatTheme(localStorage.getItem('parasite_habitat_theme') || 'abyss'); }
catch (_) { setHabitatTheme('abyss'); }

function setMembraneOrigin(element, trigger) {
  if (!element || !trigger || prefersReducedMotion()) return;
  const bounds = element.getBoundingClientRect();
  const source = trigger.getBoundingClientRect();
  element.style.transformOrigin = `${Math.round(source.left + source.width / 2 - bounds.left)}px ${Math.round(source.top + source.height / 2 - bounds.top)}px`;
}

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
  contamination: {}, spoofUsed: false,
  stationEvent: null, eventCountdownInterval: null,
  pendingTaskId: null, activeTaskId: null,
  taskStartTimer: null, taskCompletionPending: false, taskCancelPending: false,
  clueEvents: [], bodyDecayTimers: {}, settings: {}, roomPlayers: {}, sabotageReadyAt: 0, isMoving: false,
};

let _screenFadeTimer = null;
let actionFeedbackTimer = null;
let movementFrame = null;
let chatUnreadCount = 0;
let pendingChatMessage = null;
let pendingChatTimer = null;
let chatCloseMotion = null;
const CHAT_DELIVERY_TIMEOUT_MS = 5000;

function activeStationEventId() {
  return G.stationEvent?.phase === 'active' ? G.stationEvent.id : null;
}

function isCrewChatBlockedBySystem() {
  if (!G.isAlive) return false;
  const activeEvent = activeStationEventId();
  if (window.StationRules?.isSystemAffected) {
    return window.StationRules.isSystemAffected(G.activeSabotage?.type, activeEvent, 'crew_chat');
  }
  return G.activeSabotage?.type === 'comms' || activeEvent === 'solar_surge';
}

function isCrewChatAvailable() {
  return Boolean(
    socket.connected &&
    G.roomId &&
    G.playerId &&
    (G.phase === 'gameplay' || G.phase === 'meeting' || G.phase === 'voting') &&
    !isCrewChatBlockedBySystem()
  );
}

// Drafts are never serialized. A delayed acknowledgement belongs to the old channel.
const drafts=new Map();
let activeChannel='';
function switchChatChannel(input){
  const next=G.roomId && G.playerId ? [G.roomId,G.playerId,G.isAlive?'crew':'ghost'].join('/') : '';
  if(next===activeChannel)return;
  if(activeChannel){
    drafts.set(activeChannel,input.value||pendingChatMessage?.message||'');
    if(pendingChatMessage)removePendingChatMessage(pendingChatMessage.id);
    clearPendingChatMessage(false);
    setChatDeliveryError();
    const meeting=document.getElementById('meeting-chat-input');
    if(meeting)meeting.value='';
    input.value=drafts.get(next)||'';
  }
  activeChannel=next;
}

function updateChatConnectionState() {
  const input = document.getElementById('chat-input');
  const send = document.getElementById('chat-send');
  const status = document.getElementById('chat-link-status');
  if (!input || !send || !status) return;

  switchChatChannel(input);
  const sessionReady = Boolean(G.roomId && G.playerId && (G.phase === 'gameplay' || G.phase === 'meeting' || G.phase === 'voting'));
  const commsDown = isCrewChatBlockedBySystem();
  const available = isCrewChatAvailable();
  const hasText = input.value.trim().length > 0;
  const frequency = document.querySelector('.chat-frequency');
  if (frequency) frequency.textContent = G.isAlive ? 'Living crew only' : 'Dead players only';
  const composerLabel = document.querySelector('label[for="chat-input"]');
  if (composerLabel) composerLabel.textContent = G.isAlive ? 'Message the living crew' : 'Message the ghosts';

  input.disabled = !available;
  send.disabled = !available || !hasText || Boolean(pendingChatMessage);
  send.classList.toggle('is-sending', Boolean(pendingChatMessage));
  send.setAttribute('aria-busy', String(Boolean(pendingChatMessage)));
  loading.inline(status, available && pendingChatMessage);
  if (hasText || !available) {
    send.classList.remove('is-delivered');
    send.setAttribute('aria-label', 'Transmit message');
  }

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
    input.placeholder = activeStationEventId() === 'solar_surge'
      ? 'Solar surge interference — radio offline'
      : 'Communications are disrupted';
  } else if (pendingChatMessage) {
    status.textContent = 'Transmitting';
    status.dataset.state = 'sending';
    input.placeholder = 'Sending message...';
  } else {
    status.textContent = 'Link live';
    status.dataset.state = 'live';
    input.placeholder = G.isAlive ? 'Share an observation...' : 'Speak with the ghosts...';
  }
  const meetingInput = document.getElementById('meeting-chat-input');
  const meetingSend = document.getElementById('meeting-chat-send');
  if (meetingInput) {
    meetingInput.disabled = !available;
    meetingInput.placeholder = !socket.connected
      ? 'Reconnecting...'
      : commsDown
        ? 'Communications disrupted'
        : G.isAlive
          ? 'Say something...'
          : 'Message the ghosts...';
  }
  if (meetingSend) {
    meetingSend.disabled = !available;
    meetingSend.setAttribute('aria-disabled', String(!available));
  }
}

function makeChatMessageId() {
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clearPendingChatMessage(refresh=true) {
  if (pendingChatTimer) clearTimeout(pendingChatTimer);
  pendingChatTimer = null;
  pendingChatMessage = null;
  if(refresh)updateChatConnectionState();
}

function findChatMessageElements(clientMessageId) {
  if (!clientMessageId) return [];
  return [...document.querySelectorAll('[data-client-message-id]')]
    .filter((element) => element.dataset.clientMessageId === clientMessageId &&
      element.closest('[data-pid]')?.dataset.pid === G.playerId);
}

function markChatMessageDelivered(clientMessageId) {
  findChatMessageElements(clientMessageId).forEach((element) => element.classList.remove('is-pending'));
  const send = document.getElementById('chat-send');
  send?.classList.add('is-delivered');
  send?.setAttribute('aria-label', 'Message delivered');
}

function removePendingChatMessage(clientMessageId) {
  findChatMessageElements(clientMessageId).forEach((element) => element.remove());
}

function setChatDeliveryError(message = '') {
  const feedback = document.getElementById('chat-delivery-error');
  feedback.textContent = message;
  feedback.hidden = !message;
}

function restorePendingChatMessage(message, error) {
  const input = document.getElementById('chat-input');
  if (input && !input.value.trim()) input.value = message;
  clearPendingChatMessage();
  updateChatCounter(input, 'chat-char-count');
  setChatDeliveryError(error);
  if (isChatOpen()) input?.focus({preventScroll: true});
}

function failPendingChatMessage(data) {
  if (data?.context !== 'chat') return false;
  if (pendingMeetingChat && (!data.clientMessageId || data.clientMessageId === pendingMeetingChat.id)) {
    const failed = pendingMeetingChat;
    pendingMeetingChat = null;
    const inp = document.getElementById('meeting-chat-input');
    if (inp && !inp.value.trim()) {
      inp.value = failed.message;
      updateChatCounter(inp, 'meeting-char-count');
    }
    toast(data.message || 'Message not delivered. Draft restored.', 'error');
    return true;
  }
  if (!pendingChatMessage) return false;
  if (data.clientMessageId && data.clientMessageId !== pendingChatMessage.id) return false;
  const { id, message } = pendingChatMessage;
  removePendingChatMessage(id);
  restorePendingChatMessage(message, data.message || 'Message not delivered. Try again.');
  return true;
}

function syncChatBadge() {
  const hasUnread = chatUnreadCount > 0;
  ['chat-badge'].forEach(id => {
    const badge = document.getElementById(id);
    if (!badge) return;
    badge.hidden = !hasUnread;
    badge.textContent = hasUnread ? (chatUnreadCount > 99 ? '99+' : String(chatUnreadCount)) : '';
  });
}

function markChatUnread(data) {
  if (data.playerId === G.playerId || isChatOpen()) return;
  chatUnreadCount = Math.min(100, chatUnreadCount + 1);
  syncChatBadge();
}

function dockAudioControls(target) {
  const controls = document.getElementById('audio-controls');
  if (!controls || !target || controls.parentElement === target) return;
  toggleAudioSettingsPanel(false);
  target.append(controls);
}

function syncScreenAudio(id = document.querySelector('.screen.active:not(.fade-out)')?.id) {
  const menuPhases = ['screen-game', 'screen-meeting', 'screen-voting'];
  const screen = document.getElementById(menuPhases.includes(id) ? 'screen-pause' : id);
  const excludedDock = innerWidth >= 769 ? 'compact' : 'desktop';
  dockAudioControls(screen?.querySelector('[data-audio-dock]:not([data-audio-dock="' + excludedDock + '"])'));
}

function showScreen(id) {
  if(id!=='screen-game'){clearCrewRequests();cancelCrewInteractGesture();}
  if (id !== 'screen-role') {
    pendingBriefing = null;
    window.RoleBriefing?.end();
  }
  if (id !== 'screen-game') closeCommandMenu(false);
  const target = document.getElementById(id);
  if (!target) return;
  if (id !== 'screen-game') setChatOpen(false, false);
  if (id !== 'screen-pause' && id !== 'screen-how') {
    _pauseReturnScreen = null;
    _pauseFromPause = false;
  }
  if (_screenFadeTimer) { clearTimeout(_screenFadeTimer); _screenFadeTimer = null; }
  const current = document.querySelector('.screen.active:not(.fade-out)');
  if (current && current !== target) {
    toggleAudioSettingsPanel(false);
    window.GameMotion?.cancel(current);
    current.classList.add('fade-out');
    const fadeMs = prefersReducedMotion() ? 0 : 200;
    _screenFadeTimer = setTimeout(() => {
      if (current !== target) current.classList.remove('active', 'fade-out');
    }, fadeMs);
  }
  document.querySelectorAll('.screen').forEach(s => {
    if (s !== current && s !== target) s.classList.remove('active', 'fade-out');
  });
  target.classList.remove('fade-out');
  target.classList.add('active');
  document.querySelectorAll('.screen').forEach(screen => { screen.inert = screen !== target; });
  if (id !== 'screen-game') { target.tabIndex = -1; target.focus({ preventScroll: true }); }
  document.body.classList.toggle('game-active', id === 'screen-game');
  syncScreenAudio(id);
  if (id !== 'screen-results' && G.resultsTimer) {
    clearInterval(G.resultsTimer);
    G.resultsTimer = null;
  }
  if (id !== 'screen-game') {
    closeEvidence(false, true);
    closeActionPicker(false);
    closeMinigame(false);
    closeSabotagePanel(false);
    closeGamePanel(false);
  }
  if (id === 'screen-how') {
    const pages = target.querySelector('.manual-pages');
    if (pages) { pages.scrollTop = 0; pages.focus({preventScroll:true}); }
  }
  if (current !== target) window.GameMotion?.enter(target);
  window.Orbit?.screen(id);
  window.Pilot?.screen(id);
  window.Expedition?.screen(id);
  window.Incident?.screen(id);
}

let _pauseReturnScreen = null;
function openPause() {
  if (G.phase !== 'gameplay' && G.phase !== 'meeting' && G.phase !== 'voting') return;
  if (_pauseReturnScreen) return;
  _pauseReturnScreen = G.phase === 'gameplay' ? 'screen-game'
    : G.phase === 'meeting' ? 'screen-meeting' : 'screen-voting';
  const alive = G.players.filter(p => p.isAlive !== false).length;
  const sub = document.getElementById('pause-sub');
  const fileNo = document.getElementById('pause-file-no');
  if (sub) sub.textContent = `The round continues while this menu is open. ${alive} crew remain.`;
  if (fileNo) fileNo.textContent = G.roomId ? `ROOM ${G.roomId}` : 'SESSION CONTROL';
  const exit = document.getElementById('btn-exit-game');
  if (exit) exit.disabled = _gameExitPending;
  showScreen('screen-pause');
  document.querySelector('#screen-pause .btn-primary')?.focus();
}

function closePause() {
  if (!_pauseReturnScreen) return;
  const back = _pauseReturnScreen;
  _pauseReturnScreen = null;
  showScreen(back);
  if (back === 'screen-game') document.getElementById('btn-actions')?.focus({preventScroll:true});
  else document.querySelector('#' + back + ' .round-menu-button')?.focus({preventScroll:true});
}

function openPauseHelp() {
  _pauseFromPause = true;
  showScreen('screen-how');
}

let _pauseFromPause = false;

function howToBack() {
  const paused=_pauseFromPause;
  _pauseFromPause=false;
  showScreen(paused?'screen-pause':'screen-landing');
  document.querySelector(paused?'#screen-pause [onclick="openPauseHelp()"]':'#screen-landing [aria-label="How to play"]')?.focus({preventScroll:true});
}

window.openPause = openPause;
window.closePause = closePause;
window.howToBack = howToBack;

function toast(msg, type = 'info', dur = 3500) {
  window.dispatchEvent(new CustomEvent('station-notice',{detail:{msg:String(msg),type}}));
  const feedback = document.getElementById('action-feedback');
  if (feedback && G.phase === 'gameplay' && document.getElementById('screen-game')?.classList.contains('active') && ['info','success','error','warning'].includes(type)) {
    const priority = type==='error'?3:type==='warning'?2:1;
    if(!feedback.hidden && Number(feedback.dataset.priority)>priority)return;
    const duplicate=!feedback.hidden&&feedback.dataset.message===String(msg);
    feedback.dataset.priority=String(priority);
    feedback.dataset.count=String(duplicate?Number(feedback.dataset.count)+1:1);
    feedback.dataset.message=String(msg);
    if (actionFeedbackTimer) clearTimeout(actionFeedbackTimer);
    const glyph = document.createElement('span');
    glyph.setAttribute('aria-hidden', 'true');
    glyph.innerHTML = icon(priority>1?'warning':type === 'success' ? 'check' : 'inspect', 16);
    const copy = document.createElement('span');
    copy.textContent = String(msg)+(duplicate?' ×'+feedback.dataset.count:'');
    feedback.replaceChildren(glyph, copy);
    feedback.hidden = false;

    actionFeedbackTimer = setTimeout(() => { feedback.hidden = true; }, dur);
    return;
  }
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
  const limit = window.matchMedia('(max-width: 768px)').matches ? 1 : 2;
  while (c.children.length >= limit) c.firstElementChild.remove();
  c.appendChild(t);
  t.addEventListener('mouseenter', () => { t.style.animationPlayState = 'paused'; t.querySelector('.toast-bar-fill').style.animationPlayState = 'paused'; });
  t.addEventListener('mouseleave', () => { t.style.animationPlayState = 'running'; t.querySelector('.toast-bar-fill').style.animationPlayState = 'running'; });
  setTimeout(() => { t.style.animation = 'toast-out 0.35s cubic-bezier(0.4,0,1,1) forwards'; setTimeout(() => t.remove(), 360); }, dur);
}

function esc(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function shuffleArr(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sfx(name) {
  if(document.documentElement.dataset.captions==='on'&&name!=='footstep')window.dispatchEvent(new CustomEvent('local-cue',{detail:name}));
  if (window.ParasiteAudio?.sfx?.[name]) window.ParasiteAudio.sfx[name]();
}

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
    track.style.setProperty('--volume-position', (vol * 100) + '%');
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

function prefersReducedMotion() {
  return document.documentElement.dataset.still === 'on' || document.documentElement.dataset.lowFx === 'on' || !!window.ParasiteAudio?.prefersReducedMotion?.() || !!window.ParasiteAudio?.isReducedAudio?.();
}
function crewInteractGesture() {
  return !!window.RoomExplorer?.interact?.();
}
function cancelCrewInteractGesture() {
  window.RoomExplorer?.cancelInteract?.();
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
  panel.inert = !willOpen;
  if (willOpen) {
    panel.removeAttribute('hidden');
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onAudioSettingsOutsideClick, true);
    document.addEventListener('keydown', onAudioSettingsKeydown, true);
    window.dispatchEvent(new Event('settings-open'));
  } else {
    panel.setAttribute('hidden', '');
    window.dispatchEvent(new Event('settings-close'));
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onAudioSettingsOutsideClick, true);
    document.removeEventListener('keydown', onAudioSettingsKeydown, true);
  }
}
function onAudioSettingsOutsideClick(e) {
  const wrap = document.querySelector('.audio-settings-wrap');
  if (wrap && !wrap.contains(e.target) && !e.target.closest?.('#console-settings')) toggleAudioSettingsPanel(false);
}
function onAudioSettingsKeydown(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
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

const COLORS = [
  '#65f1da','#ff947a','#a29aff','#ffd671','#79c9ff',
  '#ffaada','#c5ed7c','#ecf2ff','#ff7991','#84d6ae',
  '#ffc499','#6fa4fc','#d5abff','#efee84','#93d8e9'
];

// The same suit follows the player across the airlock, deck and ballot.
// Only use the public roster index, never a player's assignment.
function flightSuit(color, id, member = G.players.find(p=>p.id===id)) {
  const sprite = window.Suits?.draw(color, member?.look, member?.crewSeat);
  if (sprite) return sprite;
  return `<svg class="flight-suit" style="--crew-color:${color}" viewBox="0 0 40 50" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" aria-hidden="true">
    <path fill="#020612" d="M6 45h28v3H6Z"/>
    <path fill="#060d21" d="M12 4h16v2h4v4h2v11h2v15h-4v10h-9v-6h-6v6H8V36H4V21h2V10h2V6h4Z"/>
    <path fill="#4e627a" d="M7 11h4v14H7ZM6 24h28v11H6Z"/>
    <g fill="var(--crew-color)">
      <path class="boot-left" d="M11 33h7v11H9v-4h2Z"/>
      <path class="boot-right" d="M22 33h7v7h2v4h-9Z"/>
      <path d="M9 22h22v12H9ZM6 25h3v8H6ZM31 25h3v8h-3Z"/>
      <path class="suit-body" d="M12 6h16v2h3v13h-3v2H12v-2H9V8h3Z"/>
    </g>
    <path fill="#13253c" d="M13 11h17v8h-2v2H15v-2h-2Z"/>
    <path fill="#9efbff" d="M15 13h13v2h-7v2h-4v2h-2Z"/>
    <path fill="#efffff" d="M12 8h10v2H12ZM16 29h8v2h-8Z"/>
    <path fill="#1f3853" d="M12 34h16v3H12ZM10 41h8v3h-8ZM22 41h8v3h-8Z"/>
    <path fill="#ff995e" d="M20 29h4v2h-4ZM8 10h3v2H8Z"/>
  </svg>`;
}

function playerColor(idx) { return COLORS[Math.abs(idx) % COLORS.length]; }
function playerColorById(id) {
  const i = G.players.findIndex(p => p.id === id);
  return playerColor(G.players[i]?.crewSeat ?? (i >= 0 ? i : 0));
}

let entryPending = null;
let entryTimeout = null;
function setEntryPending(kind, pending, message = '') {
  const button = document.getElementById(kind === 'create' ? 'btn-create-room' : 'btn-join-room');
  const feedback = document.getElementById(`${kind}-feedback`);
  if (button) { button.disabled = pending; button.textContent = pending ? (kind === 'create' ? 'Creating room...' : 'Joining room...') : (kind === 'create' ? 'Create Room' : 'Join Room'); }
  if (feedback) feedback.textContent = message;
  if (entryTimeout) clearTimeout(entryTimeout);
  entryPending = pending ? kind : null;
  if (pending) {
    loading.begin(kind, {
      mapId: kind === 'create' ? document.getElementById('create-map')?.value : undefined,
      returnFocus: button,
      recovery: {
        label: 'Cancel & edit',
        delay: 5000,
        run: () => setEntryPending(kind, false, 'Request cancelled. Try again when ready.'),
      },
    });
    entryTimeout = setTimeout(() => setEntryPending(kind, false, 'The station did not respond. Check your connection and try again.'), 8000);
  } else {
    loading.end(kind);
  }
}
function validateEntryName(name, kind) {
  if (!/^[A-Za-z0-9 _-]{2,20}$/.test(name)) {
    setEntryPending(kind, false, 'Use 2–20 letters, numbers, spaces, hyphens or underscores.');
    document.getElementById(`${kind}-name`)?.focus();
    return false;
  }
  if (!socket.connected) { setEntryPending(kind, false, 'Connecting to the station. Please try again shortly.'); return false; }
  return true;
}
function createRoom() {
  if (entryPending) return;
  const name = document.getElementById('create-name')?.value.trim();
  if (!validateEntryName(name || '', 'create')) return;
  sfx('click');
  const settings = {};
  const capacity = document.querySelector('#crew-limit');
  if (capacity) settings.maxPlayers = Number(capacity.value);
  const parasites = document.getElementById('create-parasites')?.value;
  if (parasites !== undefined && parasites !== '' && parasites !== 'auto') settings.parasiteCount = parseInt(parasites, 10);
  if (settings.maxPlayers <= 2 * settings.parasiteCount) {
    setEntryPending('create', false, 'Choose fewer parasites or raise the crew limit.');
    capacity.focus();
    return;
  }
  const tasks = document.getElementById('create-tasks')?.value;
  if (tasks !== undefined && tasks !== '') settings.taskCount = parseInt(tasks, 10);
  const variants = document.getElementById('create-variants')?.checked;
  if (variants !== undefined) settings.enableRoleVariants = variants;
  const anon = document.getElementById('create-anon')?.checked;
  if (anon !== undefined) settings.anonymousVoting = anon;
  const mapId = document.getElementById('create-map')?.value;
  if (mapId !== undefined && mapId !== '') settings.mapId = mapId;
  for (const [id, key] of [['create-kill','killCooldown'],['create-discussion','meetingDuration'],['create-voting','votingDuration']]) {
    const field = document.getElementById(id);
    if (!field.checkValidity()) { field.closest('details').open = true; field.reportValidity(); return; }
    settings[key] = Number(field.value) * 1000;
  }
  setEntryPending('create', true);
  socket.emit('create_room', { playerName: name, settings, look: window.Suits?.look });
}

function joinRoom() {
  if (entryPending) return;
  const code = document.getElementById('join-code')?.value.trim().toUpperCase();
  const name = document.getElementById('join-name')?.value.trim();
  if (!/^[A-Z0-9]{6}$/.test(code || '')) { setEntryPending('join', false, 'Enter the six-character code shared by your host.'); document.getElementById('join-code')?.focus(); return; }
  if (!validateEntryName(name || '', 'join')) return;
  setEntryPending('join', true);
  sfx('click');
  socket.emit('join_room', { roomId: code, playerName: name, look: window.Suits?.look });
}

async function copyRoomCode(button) {
  const code = G.roomId;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    toast(`Copy unavailable. Your room code is ${code}.`, 'warning');
    return;
  }
  if (G.roomId !== code) return;
  toast(`Code ${code} copied!`, 'success');
  sfx('click');
  if (button?.matches('.btn-copy:not(.copied)')) {
    button.classList.add('copied');
    button.innerHTML = icon('check', 16);
    setTimeout(() => {
      button.classList.remove('copied');
      button.innerHTML = icon('copy', 16);
    }, 1600);
  }
}

function positionSegmentSelection(box, animate = false) {
  const selected = box.querySelector('button.sel,button[role="tab"][aria-selected="true"]');
  const selection = box.querySelector('.seg-selection,.panel-selection');
  if (!selection || !selected?.offsetWidth) return;
  if (!animate) box.classList.add('seg-positioning');
  const bounds = box.getBoundingClientRect();
  const target = selected.getBoundingClientRect();
  selection.style.width = `${target.width}px`;
  selection.style.height = `${target.height}px`;
  selection.style.transform = `translate(${target.left - bounds.left - box.clientLeft}px, ${target.top - bounds.top - box.clientTop}px)`;
  if (!animate) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('seg-positioning')));
}
function segWire(id) {
  const box = document.getElementById(id);
  if (!box) return;
  if (id !== 'seg-map') {
    const selection = document.createElement('span');
    selection.className = 'seg-selection'; selection.setAttribute('aria-hidden', 'true');
    box.append(selection); box.classList.add('seg-sliding');
    new ResizeObserver(() => positionSegmentSelection(box)).observe(box);
  }
  box.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    box.querySelectorAll('button[data-v]').forEach(x => x.classList.remove('sel'));
    box.querySelectorAll('button[data-v]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    b.classList.add('sel');
    const input = box.querySelector('input[type="hidden"]');
    if (input) input.value = b.dataset.v;
    positionSegmentSelection(box, true);
  });
}
segWire('seg-par'); segWire('seg-task'); segWire('seg-map');

function enhanceMissionTabs() {
  const tabs = document.querySelector('.panel-tabs');
  if (!tabs) return;
  const buttons = [...tabs.querySelectorAll('[role="tab"]')];
  const selection = document.createElement('span');
  selection.className = 'panel-selection';
  selection.setAttribute('aria-hidden', 'true');
  tabs.prepend(selection);
  tabs.classList.add('tabs-sliding');
  let selectedId = tabs.querySelector('[aria-selected="true"]')?.id;
  let pendingFrame = 0;
  let panelMotion;
  const sync = (animate = false) => {
    const selected = tabs.querySelector('[aria-selected="true"]');
    buttons.forEach(button => { button.tabIndex = isMobileGameLayout() || button === selected ? 0 : -1; });
    positionSegmentSelection(tabs, animate);
    if (selected && selected.id !== selectedId) {
      panelMotion?.cancel();
      const panel = document.getElementById(selected.getAttribute('aria-controls'));
      if (!prefersReducedMotion() && !isMobileGameLayout() && panel?.checkVisibility() && !panel.closest('[inert]')) {
        panelMotion = panel.animate([{ opacity: .45, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], { duration: 180, easing: 'cubic-bezier(.22,.8,.25,1)' });
      }
      selectedId = selected?.id;
    }
  };
  new MutationObserver(() => {
    cancelAnimationFrame(pendingFrame);
    pendingFrame = requestAnimationFrame(() => sync(true));
  }).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  const observer = new ResizeObserver(() => sync());
  observer.observe(tabs);
  buttons.forEach(button => observer.observe(button));
  tabs.addEventListener('keydown', event => {
    if (isMobileGameLayout() || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const current = buttons.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[index].click();
    buttons[index].focus({ preventScroll: true });
  });
  window.matchMedia('(min-width:769px)').addEventListener('change', () => sync());
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', event => {
    if (event.matches) panelMotion?.cancel();
  });
  requestAnimationFrame(() => sync());
}
enhanceMissionTabs();

function syncNumberSteppers() {
  document.querySelectorAll('.number-stepper').forEach(wrapper => {
    const input = wrapper.querySelector('input');
    const value = input.valueAsNumber;
    wrapper.querySelectorAll('button').forEach(button => {
      const increment = Number(button.dataset.step);
      button.disabled = input.disabled || input.readOnly || (Number.isFinite(value)
        && (increment > 0 ? input.max !== '' && value >= Number(input.max) : input.min !== '' && value <= Number(input.min)));
    });
  });
}
function enhanceNumberInputs() {
  document.querySelectorAll('input[type="number"]').forEach(input => {
    if (input.closest('.number-stepper')) return;
    const wrapper = document.createElement('div'); wrapper.className = 'number-stepper';
    input.before(wrapper); wrapper.append(input);
    const controls = document.createElement('div'); controls.className = 'number-stepper-controls';
    const label = document.querySelector(`label[for="${input.id}"]`)?.textContent.trim() || 'value';
    [1, -1].forEach(step => {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.step = step;
      button.setAttribute('aria-label', `${step > 0 ? 'Increase' : 'Decrease'} ${label}`);
      button.setAttribute('aria-controls', input.id);
      button.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path transform="${step > 0 ? '' : 'translate(0 16) scale(1 -1)'}" d="M6 4h4v2h2v2h2v3h-3V9H9V7H7v2H5v2H2V8h2V6h2Z"/></svg>`;
      button.addEventListener('click', () => {
        if (input.disabled || input.readOnly) return;
        step > 0 ? input.stepUp() : input.stepDown();
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        syncNumberSteppers();
      });
      controls.append(button);
    });
    wrapper.append(controls);
    input.addEventListener('input', syncNumberSteppers);
    input.addEventListener('change', syncNumberSteppers);
  });
  syncNumberSteppers();
}

socket.on('room_created', (data) => {
  setEntryPending('create', false);
  G.settings = data.settings || {}; G.hostId = data.hostId;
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
  setEntryPending('join', false);
  G.settings = data.settings || {}; G.hostId = data.hostId;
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
  if (data.hostId) G.hostId = data.hostId;
  G.players = data.players || G.players;
  renderLobby();
  sfx('notify');
});

function refreshRosterUI(data) {
  if (Array.isArray(data?.players)) G.players = data.players;
  if (data?.hostId) {
    G.hostId = data.hostId;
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
  clearSession();
  resetClientSession();
  showScreen('screen-landing');
  toast('You left the room', 'info');
});

let _exitLobbyPending = false;
let _exitLobbyTimer;

function finishLobbyExit() {
  clearTimeout(_exitLobbyTimer);
  _exitLobbyPending = false;
  const button = document.getElementById('btn-exit-lobby');
  if (button) { button.disabled = false; button.classList.remove('is-loading'); }
  loading.end('leave');
}

function exitLobby() {
  const btn = document.getElementById('btn-exit-lobby');
  if (_exitLobbyPending || startingRound) return;
  if (!G.roomId) { showScreen('screen-landing'); return; }
  if (!socket.connected) { toast('Reconnect before leaving the room.', 'warning'); return; }
  _exitLobbyPending = true;
  if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
  loading.begin('leave', {roomCode: G.roomId, returnFocus: btn});
  _exitLobbyTimer = setTimeout(() => {
    finishLobbyExit();
    toast('The station did not confirm your departure. Try again.', 'error');
  }, 2500);
  socket.emit('leave_room', { roomId: G.roomId });
}
window.exitLobby = exitLobby;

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

function finishGameExit() {
  clearTimeout(_gameExitTimer);
  _gameExitTimer = null;
  _gameExitPending = false;
  setGameExitPending(false);
  loading.end('exit');
}

function closeGameExitDialog(force = false, restoreFocus = true) {
  if (_gameExitPending && !force) return false;
  const dialog = document.getElementById('game-exit-dialog');
  if (!dialog || dialog.classList.contains('hidden')) return false;
  dialog.classList.add('hidden');
  dialog.inert = true;
  dialog.setAttribute('aria-hidden', 'true');
  if (restoreFocus && _gameExitReturnFocus?.isConnected) _gameExitReturnFocus.focus();
  _gameExitReturnFocus = null;
  return true;
}

function requestGameExit() {
  if (_gameExitPending) return;
  if (!G.roomId || !['gameplay', 'meeting', 'voting'].includes(G.phase)) {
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
  setChatOpen(false, false);
  closeGamePanel(false);
  closeSabotagePanel(false);
  dialog.classList.remove('hidden');
  dialog.inert = false;
  dialog.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => document.getElementById('btn-cancel-game-exit')?.focus());
}

function exitGame() {
  if (_gameExitPending || !G.roomId || !G.playerId) return;
  if (!socket.connected) { toast('Reconnect before exiting the mission.', 'warning'); return; }
  finishMeetingRequest();
  _gameExitPending = true;
  setGameExitPending(true);
  loading.begin('exit', {roomCode: G.roomId, returnFocus: document.getElementById('btn-confirm-game-exit')});
  _gameExitTimer = setTimeout(() => {
    finishGameExit();
    toast('Exit confirmation timed out. Your mission is still active.', 'error');
  }, 5000);
  socket.emit('exit_game', { roomId: G.roomId, playerId: G.playerId });
}

function completeGameExit() {
  clearSession();
  resetClientSession();
  showScreen('screen-landing');
  toast('You exited the mission', 'info');
}

window.requestGameExit = requestGameExit;
window.closeGameExitDialog = closeGameExitDialog;
window.exitGame = exitGame;

socket.on('left_game', completeGameExit);

socket.on('room_settings_updated', data => { G.settings = data.settings || G.settings; renderLobby(); });

function updateLobbyControls() {
  const editor = document.getElementById('lobby-settings-editor');
  if (editor) {
    editor.classList.toggle('hidden', !G.isHost);
    if (!G.isHost) editor.open = false;
  }
  document.getElementById('host-controls')?.classList.toggle('hidden', !G.isHost);
  document.getElementById('waiting-msg')?.classList.toggle('hidden', G.isHost);
}

function renderLobby() {
  document.querySelectorAll('#lobby-settings-editor [data-setting]').forEach(control => {
    const value = G.settings[control.dataset.setting];
    if (control.type === 'checkbox') control.checked = !!value;
    else control.value = value == null ? 'auto' : control.type === 'number' ? Number(value) / 1000 : value;
  });
  syncNumberSteppers();
  const grid = document.getElementById('lobby-players');
  if (!grid) return;
  const ready=document.getElementById('crew-ready');
  if(ready){
    const checked=G.players.find(p=>p.id===G.playerId)?.ready===true;
    ready.setAttribute('aria-pressed',String(checked));
    ready.textContent=checked?'Ready ✓ · Undo':'Mark ready';
  }
  const animatePlayers = window.GameMotion?.capture(grid, '.player-card');
  grid.innerHTML = G.players.map((p, i) => {
    const idle = window.Suits?.idleDelay?.(p.id, p.crewSeat ?? i) || '-0.000s';
    return `
    <div class="player-card" role="listitem" data-motion-key="${esc(p.id)}">
      <div class="player-avatar" style="--idle-delay:${idle}">${flightSuit(playerColor(p.crewSeat ?? i), p.id, p)}</div>
      <div class="player-card-meta">
        <div class="player-card-name">${esc(p.name)}</div>
        <div class="player-card-sub">CREW ${String((p.crewSeat ?? i)+1).padStart(2,'0')}${p.id === G.hostId ? ' / HOST' : ''}${p.ready ? ' · READY' : ''}</div>
      </div>
      ${p.id === G.playerId ? '<div class="player-you-badge">YOU</div>' : ''}
      <span class="player-ready-dot" aria-hidden="true"></span>
    </div>`;
  }).join('');

  document.dispatchEvent(new Event('crew-roster-rendered'));
  const n = G.players.length;
  const hint = document.getElementById('lobby-hint');
  if (hint) hint.textContent = `${n} / ${G.settings.maxPlayers || 10} crew aboard · ${G.players.filter(p=>p.ready).length} ready`;
  const balanceHint = document.getElementById('lobby-balance-hint');
  if (balanceHint && window.BalanceRules?.formatBracketSummary) {
    balanceHint.textContent = window.BalanceRules.formatBracketSummary(Math.max(4, n));
  }
  syncRoundStartButton();
  const count = document.getElementById('player-count-visual');
  if (count) count.innerHTML = Array.from({ length: G.settings.maxPlayers || 10 }, (_, i) => `<i class="${i < n ? 'filled' : ''}"></i>`).join('');
  const status = document.getElementById('lobby-status');
  if (status) {
    const settings = G.settings;
    const orbitIcon = icon('planet', 20);
    const timerIcon = icon('clock', 20);
    const voteIcon = icon('ballot', 20);
    const layersIcon = icon('tasks', 20);
    const settingTiles = [
      [orbitIcon, settings.mapId === 'outpost_ring' ? 'Outpost Ring' : 'Station Core'],
      [icon('parasite', 20), settings.parasiteCount ? `${settings.parasiteCount} ${settings.parasiteCount === 1 ? 'parasite' : 'parasites'}` : 'Auto parasite count'],
      [icon('human', 20), `${settings.taskCount || 3} tasks / human`],
      [timerIcon, `${(settings.killCooldown || 45000) / 1000}s kill cooldown`],
      [voteIcon, settings.anonymousVoting ? 'Anonymous voting' : 'Visible vote totals'],
      [layersIcon, settings.enableRoleVariants ? 'Role variants on' : 'Standard roles'],
    ];
    status.innerHTML = `<div class="lobby-settings">${settingTiles.map(([glyph, label]) => `<span><span class="lobby-setting-icon">${glyph}</span><span>${esc(label)}</span></span>`).join('')}</div>`;
  }
  animatePlayers?.();
}

let startingRound = false;
let roundRequestTimer;
// Server timestamps identify rounds. Relative durations keep skewed client clocks safe.
let revealId = null;
let roleRevealEndsAt = 0;
let roleRevealEndsPerf = 0;
let revealDuration = 0;
let assignmentReceived = false;
let pendingBriefing = null;
function setRoleRevealRemaining(remainingMs, { clamp = false } = {}) {
  const safe = Math.max(0, Number(remainingMs) || 0);
  const candidatePerf = performance.now() + safe;
  roleRevealEndsPerf = clamp && roleRevealEndsPerf > 0
    ? Math.min(roleRevealEndsPerf, candidatePerf)
    : candidatePerf;
  const effective = Math.max(0, Math.round(roleRevealEndsPerf - performance.now()));
  roleRevealEndsAt = Date.now() + effective;
  return effective;
}
function getRoleRevealRemaining() {
  if (roleRevealEndsPerf > 0) return Math.max(0, Math.round(roleRevealEndsPerf - performance.now()));
  return Math.max(0, roleRevealEndsAt - Date.now());
}
window.addEventListener('briefing-ready', () => {
  if (G.phase === 'role_reveal') pendingBriefing?.();
  pendingBriefing = null;
});

function minimumCrewToStart() {
  return Math.max(4, 2 * (G.settings.parasiteCount || 0) + 1);
}

function syncRoundStartButton() {
  const button = document.getElementById('btn-start-round');
  if (!button) return;
  const crewCount = G.players.length;
  const minimum = minimumCrewToStart();
  const hint = document.getElementById('start-hint');
  if (hint) hint.textContent = crewCount >= minimum
    ? `${crewCount} crew ready to launch`
    : `Need at least ${minimum} crew (${crewCount}/${minimum})`;
  button.disabled = startingRound || !G.isHost || crewCount < minimum;
  button.querySelector('span').textContent = startingRound ? 'Assigning roles…' : 'Start Round';
}

function finishRoundStart() {
  clearTimeout(roundRequestTimer);
  startingRound = false;
  syncRoundStartButton();
  loading.end('round');
}

function startGame() {
  if (startingRound || _exitLobbyPending || G.phase !== 'lobby') return;
  if (!G.isHost) return toast('Only the host can start the game', 'error');
  const minimum = minimumCrewToStart();
  if (G.players.length < minimum) return toast(`Need at least ${minimum} players (${G.players.length}/${minimum})`, 'error');
  if (!socket.connected) return toast('Reconnect before starting the round.', 'warning');
  sfx('click');
  startingRound = true;
  syncRoundStartButton();
  loading.begin('round', {
    mapId: G.settings?.mapId,
    returnFocus: document.getElementById('btn-start-round'),
    recovery: {
      label: 'Back to lobby',
      delay: 5000,
      run: () => {
        finishRoundStart();
        toast('Returned to lobby. Try starting the round again.', 'warning');
      },
    },
  });
  roundRequestTimer = setTimeout(() => {
    finishRoundStart();
    toast('The station did not confirm the round. Try again.', 'error');
  }, 8000);
  socket.emit('start_game', { roomId: G.roomId });
}

function updateLobbySetting(control) {
  if (!G.isHost || !control.checkValidity()) { control.reportValidity(); return; }
  const key = control.dataset.setting;
  if (key === 'parasiteCount' && Number(control.value) * 2 >= G.settings.maxPlayers) {
    control.value = G.settings.parasiteCount ?? 'auto';
    toast('Choose fewer parasites for this crew limit.', 'warning');
    return;
  }
  const value = control.type === 'checkbox' ? control.checked : control.type === 'number' ? Number(control.value) * 1000 : control.value;
  socket.emit('update_room_settings', { roomId: G.roomId, settings: { [key]: value } });
}

function applyBalancedPreset() {
  if (!G.isHost || !window.BalanceRules?.recommendedSettings) return;
  const crewCount = Math.max(4, G.players.length);
  const preset = window.BalanceRules.recommendedSettings(crewCount);
  const cap = Number(G.settings?.maxPlayers) || 10;
  if (!window.BalanceRules.isValidParasiteRatio(cap, preset.parasiteCount)) {
    preset.parasiteCount = window.BalanceRules.maxParasitesFor(cap);
  }
  socket.emit('update_room_settings', { roomId: G.roomId, settings: preset });
}

function renderRoleAssignment(data, locked = false) {
  resetTaskSession();
  G.role = data.role; G.variant = data.variant || null;
  G.tasks = data.tasks || []; G.completedTasks = [];
  G.teammates = data.parasiteIds || [];
  G.medicUsed = false; G.detectiveUsed = false; G.janitorUsed = false;
  G.spoofUsed = false; G.contamination = {};
  G.cameraCooldown = 0; stopCameraCooldown();
  saveGameState();
  const show = () => window.RoleBriefing.show(data, G.playerId, getRoleRevealRemaining(), revealDuration, locked, true);
  if (window.RoleBriefing) show();
  else {
    // A restore can beat the deferred bundle. Never reveal on its eventual load.
    locked = true;
    pendingBriefing = show;
  }
}
socket.on('role_assigned', data => {
  if (G.phase !== 'role_reveal' || assignmentReceived || !data ||
      !['human','parasite'].includes(data.role) || (data.revealId ?? null) !== revealId) return;
  assignmentReceived = true;
  if (Number.isFinite(data.revealRemainingMs)) {
    setRoleRevealRemaining(data.revealRemainingMs, { clamp: true });
  }
  renderRoleAssignment(data);
  finishRoundStart();
  showScreen('screen-role');
  sfx('hatch');
});

socket.on('phase_changed', (data) => {
  if (data.phase === 'role_reveal' && (G.phase !== 'lobby' ||
      (revealId !== null && data.revealId === revealId))) return;
  G.phase = data.phase;
  if(G.phase!=='gameplay')resetCrewActivity();
  if (data.phase === 'role_reveal') {
    finishLobbyExit();
    clearTimeout(roundRequestTimer);
    revealId = data.revealId ?? null;
    assignmentReceived = false;
    G.contamination = {}; G.spoofUsed = false;
    updateBioBanner();
    revealDuration = Math.max(0, Number(data.duration) || 0);
    setRoleRevealRemaining(remainingFromServer(data, revealDuration));
    window.RoleBriefing?.prepare();
    startingRound = true;
    syncRoundStartButton();
    const roundRecovery = {
      label: 'Retry connection',
      delay: 4500,
      run: () => retryConnection(reconnectSession()),
    };
    if (loading.stage === 'round') {
      loading.update({
        stage: 'round',
        title: 'Preparing the deck',
        detail: 'Waiting for your private assignment.',
        mapId: G.settings?.mapId,
        failed: false,
        recovery: roundRecovery,
      });
    } else {
      loading.begin('round', { mapId: G.settings?.mapId, recovery: roundRecovery });
    }
  } else if (data.phase === 'gameplay') {
    finishRoundStart();
    if (data.map) G.map = data.map;
    G.doors = data.roomState?.doors || {};
    G.contamination = data.contamination || {};
    G.stationEvent = data.stationEvent || null;
    G.activeSabotage = null; G.visibleBodies = [];
    G.hasVoted = false; G.votePending = false; G.votedFor = null; G.votingPlayers = [];
    clearAllSabotageFx();
    showScreen('screen-game');
    renderStationMap(); updateHUD(); updateTaskPanel();
    updatePlayersPanel(); renderActionBar(); updateTaskBar();
    updateSabotageBanner(); updateBioBanner(); updateEventBanner(); initDeadOverlay(); renderClueFeed();
    toast('Game started! Complete your tasks.', 'info', 4000);
  } else if (data.phase === 'game_over') {
    G.contamination = {}; G.spoofUsed = false; G.stationEvent = null;
    updateBioBanner(); updateEventBanner();
    window.RoleBriefing?.end();
  } else {
    G.stationEvent = null;
    updateBioBanner(); updateEventBanner();
  }
  saveGameState();
  updateChatConnectionState();
});

function startCountdown(elemId, duration) {
  const el = document.getElementById(elemId);
  if (!el) return;

  const fill = document.getElementById(elemId + '-ring');
  const total = Math.max(1, Math.ceil(duration / 1000));
  const timerKey = { 'meeting-timer': 'meetingTimer', 'voting-timer': 'votingTimer' }[elemId];
  if (timerKey && G[timerKey]) clearInterval(G[timerKey]);
  const deadlinePerf = performance.now() + Math.max(0, Number(duration) || 0);
  const pad = n => String(n).padStart(2, '0');
  let last = -1;
  const tick = () => {
    const t = Math.max(0, Math.ceil((deadlinePerf - performance.now()) / 1000));
    if (last === t) return;
    last = t;
    el.textContent = timerKey
      ? pad(Math.floor(t / 60)) + ':' + pad(t % 60) : t;
    el.classList.toggle('urgent', t > 0 && t <= 5);
    if (fill) fill.style.width = (100 * t / total) + '%';
    if (!t) {
      clearInterval(iv);
      if (timerKey) G[timerKey] = null;
    }
  };
  const iv = setInterval(tick, 250);
  if (timerKey) G[timerKey] = iv;
  tick();
}

function moveToRoom(room) {
  if (G.isMoving) return;
  if (!socket.connected) { toast('Reconnect before moving.', 'warning'); return; }
  if (!G.isAlive) { toast("You're dead - ghosts can't move", 'warning'); return; }
  if(G.doors[G.currentRoom]){toast('This room is locked. Wait for the doors to reopen.','warning');return;}
  if (G.doors[room]) { toast(`${room} is locked!`, 'error'); sfx('error'); return; }
  if (room === G.currentRoom) return;
  const bridgeDown = window.StationRules?.isSystemAffected?.(G.activeSabotage?.type, activeStationEventId(), 'outpost_bridge') ?? (G.activeSabotage?.type === 'lights');
  if(RoomPaths.passage(G.map?.id,G.currentRoom,room,G.activeSabotage?.type,bridgeDown).blocked){toast(activeStationEventId()==='voltage_dip'?'Bridge offline during power dip. Take the rim.':'Restore lights in Lab or take the rim.','warning');return;}
  if (G.map?.adjacency && !G.map.adjacency[G.currentRoom]?.includes(room)) {
    toast(`${room} is not adjacent to ${G.currentRoom}`, 'warning'); return;
  }
  if(window.RoomExplorer&&!RoomExplorer.canAt('exit',RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom,G.map.id),'exit',room))){RoomExplorer.goToAction('exit',room,()=>moveToRoom(room));return;}
  sfx('click');
  socket.emit('move_to_room', { roomId: G.roomId, playerId: G.playerId, targetRoom: room });
}

function setMovementRoute(data) {
  G.isMoving = Boolean(data);
  if (!data) {
    G.movementRoute = null;
    window.Pilot?.travel(null);
    return;
  }
  const duration = data.duration || 2000;
  const elapsed = Math.max(0, duration - (data.remainingMs ?? duration));
  G.movementRoute = { from: G.currentRoom, ...data, startedAt: Date.now() - elapsed, duration };
}

socket.on('move_started', data => {
  cancelCrewInteractGesture();
  G.isRepairing=false;
  hideFixProgress();
  setMovementRoute(data);
  window.Pilot?.travel(G.movementRoute);
  renderStationMap(); renderActionBar(); sfx('moveStart');
});
socket.on('move_completed', () => {
  setMovementRoute(null);
  G.arrival = { room: G.currentRoom, startedAt: Date.now() };
  updateTaskPanel();
  renderStationMap(); renderActionBar();
});

socket.on('room_moved', (data) => {
  G.currentRoom = data.currentRoom || G.currentRoom;
  G.activeStationTasks = {};
  G.taskAssist = null;
  if(data.interior){
    const occupants=G.roomPlayers[G.currentRoom]||[];
    let own=occupants.find(p=>p.id===G.playerId);
    if(!own){own={id:G.playerId,name:G.playerName,isAlive:G.isAlive};occupants.push(own);}
    own.inTransit=false;own.interior={...data.interior,receivedAt:Date.now()};G.roomPlayers[G.currentRoom]=occupants;
  }
  const me = G.players.find(p => p.id === G.playerId);
  if (me) me.currentRoom = G.currentRoom;
  renderStationMap(); updateHUD(); updateTaskPanel();
  updatePlayersPanel(); renderActionBar(); updateBioBanner(); checkBodyReporting();
  saveGameState();
});

socket.on('body_discovered_in_room', (data) => {
  window.Incident?.discover(data.bodyId);
  if (typeof data.secondsUntilDecay === 'number') data.evidenceExpiresAt = Date.now() + data.secondsUntilDecay * 1000;
  const existingBody = G.visibleBodies.find(b => b.bodyId === data.bodyId);
  if (existingBody) Object.assign(existingBody, data);
  else G.visibleBodies.push(data);
  sfx('bodyReport');
  const ds = typeof data.secondsUntilDecay === 'number' ? ` (~${data.secondsUntilDecay}s before evidence fades)` : '';
  toast(`Body found in ${data.room}!${ds}`, 'error', 5000);
  addClueEvent('evidence', `${data.bodyName || 'Unknown'} found in ${data.room}`, data.t, data.room);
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
  addClueEvent('evidence', `Evidence for ${data.bodyName || 'Unknown'} decayed in ${data.room}`, data.t, data.room);
  toast(`Evidence in ${data.room} has decayed`, 'warning', 3000);
  renderStationMap(); renderActionBar();
});

socket.on('bodies_update', (data) => {
  G.roomPlayers = data.roomPlayers || {};
  for(const player of G.players)if(player.id!==G.playerId)delete player.currentRoom;
  Object.values(G.roomPlayers).flat().forEach(player => {
    if (player.interior) player.interior.receivedAt = Date.now();
  });
  const visibleBodies = Array.isArray(data.visibleBodies) ? data.visibleBodies.map(b=>({...b,kit:data.bodySuits?.[b.bodyId]})) : [];
  visibleBodies.filter(body => body.reported).forEach(body => {
    if (G.bodyDecayTimers[body.bodyId]) clearTimeout(G.bodyDecayTimers[body.bodyId]);
    delete G.bodyDecayTimers[body.bodyId];
  });
  G.visibleBodies = G.isAlive ? visibleBodies.filter(b => b.room === G.currentRoom) : visibleBodies;
  if (!G.isAlive) window.Incident?.observe(G.roomPlayers);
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

socket.on('sample_ready', ({taskId}) => {
  cancelCrewInteractGesture();
  if(G.activeTaskId===taskId){closeMinigame();resetTaskSession();}
  toast('Sample sealed for transport. Deliver it to the Lab.','info');
});
socket.on('task_redistributed', (data) => {
  if (!data) return;
  toast(data.message || 'Additional crew tasks assigned to you.', data.transferredSample ? 'warning' : 'info');
  updateTaskPanel();
  renderActionBar();
});
socket.on('task_checkpoint_saved', ({ taskId, checkpoint }) => {
  if (!taskId || !checkpoint) return;
  const task = G.tasks.find(item => item.id === taskId);
  if (task) task.checkpoint = checkpoint;
  if (G.activeTaskId === taskId) {
    G.activeTaskCheckpoint = checkpoint;
    updateTaskOperationStatus();
  }
  updateTaskPanel();
  saveGameState();
});
socket.on('task_station_active', (data) => {
  if (!data?.ownerId || !data.taskId) return;
  if (!G.activeStationTasks) G.activeStationTasks = {};
  const key = data.ownerId + ':' + data.taskId;
  if (data.active && data.room) G.activeStationTasks[key] = data;
  else delete G.activeStationTasks[key];
  updateTaskPanel();
});
socket.on('task_assist_updated', (data) => {
  if (!data) return;
  G.taskAssist = data.active ? data : null;
  if (data.active && data.role === 'owner') {
    toast(`Assisted by ${(data.helpers || []).join(', ') || 'crewmate'} (no cooldown on completion)`, 'info');
  } else if (data.active && data.role === 'helper') {
    toast(`Assisting ${data.ownerName || 'crewmate'} at station`, 'info');
  }
  updateTaskOperationStatus();
  updateTaskPanel();
});
socket.on('tasks_updated', (data) => {
  G.tasks = data.tasks || G.tasks;
  G.completedTasks = data.completedTasks || G.completedTasks;
  recalcProgress(); updateTaskPanel(); updateTaskBar(); renderActionBar();
  window.RoomExplorer?.render();
  saveGameState();
});


socket.on('task_started', (data) => {
  const taskId = data?.taskId;
  const task = G.tasks.find(item => item.id === taskId);
  if (!task || (G.pendingTaskId && G.pendingTaskId !== taskId) || G.activeTaskId === taskId) return;
  cancelCrewInteractGesture();
  clearPendingTaskStart();
  G.activeTaskId = taskId;
  G.activeTaskCheckpoint = data.checkpoint || task.checkpoint || null;
  G.taskCompletionPending = false;
  G.taskCancelPending = false;
  updateTaskPanel();
  renderActionBar();
  openMinigame(task, data);
});
socket.on('task_start_failed', (data) => {
  if (!data?.taskId || data.taskId !== G.pendingTaskId) return;
  cancelCrewInteractGesture();
  clearPendingTaskStart();
  updateTaskPanel();
  renderActionBar();
});
socket.on('task_completed', (data) => {
  cancelCrewInteractGesture();
  if (data.taskId === G.activeTaskId) sfx('taskComplete');
  if (!G.completedTasks.includes(data.taskId)) G.completedTasks.push(data.taskId);
  if (data.taskId === G.activeTaskId || data.taskId === G.pendingTaskId) {
    resetTaskSession();
    closeMinigame();
  }
  recalcProgress(); updateTaskPanel(); updateTaskBar(); renderActionBar();
  window.RoomExplorer?.render();
  saveGameState();
});

socket.on('task_interrupted', (data) => {
  cancelCrewInteractGesture();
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
  const summary = document.getElementById('task-summary');
  const summaryFill = document.getElementById('task-summary-fill');
  const summaryCount = document.getElementById('task-summary-count');
  document.getElementById('screen-game')?.style.setProperty('--restored', String(Math.max(0, Math.min(1,(G.taskProgress.percent||0)/100))));
  if (fill)  fill.style.width = (G.taskProgress.percent||0) + '%';
  if (count) count.textContent = `${G.taskProgress.completed}/${G.taskProgress.total}`;
  if (summary) summary.hidden = G.role === 'parasite' || !G.isAlive || document.querySelector('.panel-tabs .tab.active')?.dataset.panel === 'players';
  if (summaryFill) summaryFill.style.width = (G.taskProgress.percent||0) + '%';
  const gauge = summary?.querySelector('.task-gauge-fill');
  if (gauge) gauge.style.strokeDashoffset = 100 - Math.min(100, Math.max(0, G.taskProgress.percent || 0));
  if (summaryCount) summaryCount.textContent = `${G.taskProgress.completed}/${G.taskProgress.total}`;
  updateTaskLauncher();
}

function updateTaskPanel() {
  updateRoomTaskAction();
  const el = document.getElementById('panel-tasks');
  if (!el) return;
  const animateTasks = window.GameMotion?.capture(el, '.task-item');
  el.replaceChildren();
  window.Pilot?.tasks(el);
  if (!G.isAlive) {
    el.innerHTML = `<div class="task-empty-state">${icon('skull', 18)}<strong>Ghost mode</strong><span>Observe the station and use the dead channel. You cannot perform tasks.</span></div>`;
    return;
  }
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
    for(const task of G.tasks.filter(t=>t.isFake)){
      const decoy=document.createElement('button');
      decoy.className='action-btn';
      decoy.textContent='Decoy · '+task.room+' / '+task.name;
      decoy.disabled=task.room!==G.currentRoom||G.isMoving;
      decoy.onclick=()=>{
        closeGamePanel();
        RoomExplorer.goToAction('task',task,()=>openMinigame(task));
      };
      brief.append(decoy);
    }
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
  const priority=t=>G.completedTasks.includes(t.id)?2:t.room===G.currentRoom?0:1;
  [...G.tasks].sort((a,b)=>priority(a)-priority(b)||a.room.localeCompare(b.room)).forEach(task => {
    const done  = G.completedTasks.includes(task.id);
    const here  = task.room === G.currentRoom;
    const active = task.id === G.activeTaskId;
    const pending = task.id === G.pendingTaskId;
    const openable = !done && here && !taskSessionBusy;
    const item = document.createElement(openable ? 'button' : 'div');
    item.className = `task-item${done ? ' completed' : ''}${active ? ' is-active' : ''}${pending ? ' is-pending' : ''}`;
    item.dataset.motionKey = task.id;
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
    const stageTag = task.stage === 2 && task.minigame === 'delivery'
      ? 'Sample 2/2'
      : task.checkpoint && task.checkpoint.kind === task.minigame
        ? 'Resumed'
        : '';
    state.textContent = done ? 'Done' : active ? 'Working' : pending ? 'Starting' : stageTag || (here ? 'Ready' : 'Travel');
    info.append(name, room);
    item.append(dot, info, state);
    list.appendChild(item);
  });
  if (G.role === 'human' && G.activeStationTasks) {
    Object.values(G.activeStationTasks).forEach(entry => {
      if (!entry || entry.room !== G.currentRoom || entry.ownerId === G.playerId) return;
      const assisting = G.taskAssist?.active && G.taskAssist.role === 'helper' && G.taskAssist.taskId === entry.taskId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `task-item task-assist-btn${assisting ? ' is-active' : ''}`;
      btn.disabled = assisting || G.isMoving || Boolean(G.activeTaskId || G.pendingTaskId);
      btn.textContent = assisting ? `Assisting ${entry.ownerName}` : `Assist ${entry.ownerName} at station`;
      btn.addEventListener('click', () => {
        socket.emit('task_assist', { roomId: G.roomId, playerId: G.playerId, ownerId: entry.ownerId, taskId: entry.taskId });
      });
      list.appendChild(btn);
    });
  }
  el.appendChild(list);
  animateTasks?.();
}

function openTask(task) {
  if (typeof task === 'string') {
    try { task = JSON.parse(task); } catch (error) { toast('Task data is invalid', 'error'); return; }
  }
  if (!task?.id || G.completedTasks.includes(task.id)) return;
  if (G.pendingTaskId || G.activeTaskId) { toast('Finish or cancel the current task first', 'warning'); return; }
  if (task.room && task.room !== G.currentRoom) { toast(`Go to ${task.room} to do this task`, 'warning'); return; }
  if(window.RoomExplorer&&!RoomExplorer.canAt('task',RoomPaths.taskPoint(RoomPaths.layout(G.currentRoom,G.map.id),task))){RoomExplorer.goToAction('task',task,()=>openTask(task));return;}
  crewInteractGesture();
  G.pendingTaskId = task.id;
  if (G.taskStartTimer) clearTimeout(G.taskStartTimer);
  G.taskStartTimer = setTimeout(() => {
    if (G.pendingTaskId !== task.id) return;
    clearPendingTaskStart();
    updateTaskPanel();
    renderActionBar();
    toast('Task station did not respond. Try again.', 'error');
  }, 5000);
  updateTaskPanel();
  renderActionBar();
  socket.emit('start_task', { roomId: G.roomId, playerId: G.playerId, taskId: task.id });
}

function clearPendingTaskStart() {
  if (G.taskStartTimer) clearTimeout(G.taskStartTimer);
  G.taskStartTimer = null;
  G.pendingTaskId = null;
}

function resetTaskSession() {
  cancelCrewInteractGesture();
  clearPendingTaskStart();
  G.activeTaskId = null;
  G.activeTaskCheckpoint = null;
  G.taskCompletionPending = false;
  G.taskCancelPending = false;
}

const _minigameCleanups = [];
let _minigameReturnFocus = null;
function trackMinigameCleanup(fn) { _minigameCleanups.push(fn); }
function clearMinigameTimers() { _minigameCleanups.forEach(fn => { try { fn(); } catch(e){} }); _minigameCleanups.length = 0; }

function openMinigame(task, taskStartData = {}) {
  closeEvidence(false, true);
  const titleEl = document.getElementById('minigame-title');
  const infoEl = document.getElementById('modal-task-info');
  const content = document.getElementById('minigame-content');
  const modal   = document.getElementById('minigame-modal');
  if (!modal || !content || !task) return;
  clearMinigameTimers();
  _minigameReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (titleEl) titleEl.textContent = task.name || 'Task';
  if (infoEl) infoEl.textContent = task.room ? `Station: ${task.room}` : '';
  loading.inline(infoEl, false);
  content.innerHTML = '';
  content.removeAttribute('aria-busy');
  modal.dataset.taskId = task.id || '';
  modal.dataset.instrument = task.minigame;
  modal.dataset.taskDuration = String(Math.max(0, Number(taskStartData.duration) || 0));
  const onSuccess = () => completeTaskSuccess(task.id);
  const isFake    = !!task.isFake;
  const attempt = taskStartData.attempt;
  const checkpoint = isFake ? null : (taskStartData.checkpoint || task.checkpoint || null);
  if(window.ServiceBench && (attempt || isFake)){
    const order=ServiceBench.order(task.minigame,attempt?.seed ?? Date.now());
    ServiceBench.mount(content,order,answer=>{
      if(isFake){closeMinigame();return;}
      completeTaskSuccess(task.id,{attempt:attempt.id,answer});
    },{
      checkpoint,
      onCheckpoint: isFake || !attempt ? null : (payload) => {
        socket.emit('task_checkpoint', {
          roomId: G.roomId,
          playerId: G.playerId,
          taskId: task.id,
          attempt: attempt.id,
          stage: payload.stage,
          answer: payload.answer,
        });
      },
    });
  } else if (!window.Instruments?.run?.(content,task.minigame,isFake?closeMinigame:onSuccess)) switch (task.minigame) {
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
  window.Instruments?.mount(content, task.minigame);
  modal.setAttribute('aria-hidden', 'false');
  modal.classList.remove('hidden');
  modal.inert = false;
  setMembraneOrigin(modal.querySelector('.modal-box'), _minigameReturnFocus);
  updateTaskOperationStatus();
  requestAnimationFrame(() => {
    const firstControl = content.querySelector('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])');
    (firstControl || modal.querySelector('.btn-icon'))?.focus();
  });
}

function closeMinigame(restoreFocus = true) {
  cancelCrewInteractGesture();
  clearMinigameTimers();
  const modal = document.getElementById('minigame-modal');
  if (!modal || modal.classList.contains('hidden')) return false;
  modal.classList.add('hidden');
  modal.inert = true;
  modal.setAttribute('aria-hidden', 'true');
  delete modal.dataset.taskId;
  delete modal.dataset.taskDuration;
  if (restoreFocus && _minigameReturnFocus?.isConnected) _minigameReturnFocus.focus();
  _minigameReturnFocus = null;
  return true;
}

function completeTaskSuccess(taskId,proof={}) {
  if (!taskId || taskId !== G.activeTaskId || G.taskCompletionPending || G.taskCancelPending) return;
  G.taskCompletionPending = true;
  setMinigameControlsDisabled(true);
  updateTaskOperationStatus();
  socket.emit('submit_task_early', { roomId: G.roomId, playerId: G.playerId, taskId, ...proof });
}

function cancelMinigame() {
  cancelCrewInteractGesture();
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
  loading.inline(infoEl, G.taskCancelPending || G.taskCompletionPending);
  if (G.taskCancelPending) {
    infoEl.textContent = 'Cancelling operation';
  } else if (G.taskCompletionPending) {
    infoEl.textContent = 'Verifying completion';
  } else {
    const task = G.tasks.find(item => item.id === G.activeTaskId);
    const parts = [];
    if (task?.room) parts.push(`Station: ${task.room}`);
    if (task?.stage === 2 && task?.minigame === 'delivery') parts.push('Stage 2 / 2 · Sample Delivery');
    else if (task?.transfer) parts.push('Stage 1 / 2 · Scan Sample');
    const cp = G.activeTaskCheckpoint || task?.checkpoint;
    if (cp && task && cp.kind === task.minigame) parts.push('Checkpoint saved');
    if (G.taskAssist?.active && G.taskAssist.taskId === G.activeTaskId && G.taskAssist.helpers?.length) {
      parts.push(`Assisted by ${G.taskAssist.helpers.join(', ')}`);
    }
    infoEl.textContent = parts.join(' · ');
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

  const links = [];
  function anchorLinks() {
    if (!links.length || !svg.clientWidth) return;
    const rect = svg.getBoundingClientRect();
    const sx = svg.clientWidth / rect.width, sy = svg.clientHeight / rect.height;
    for (const {left, right, path} of links) {
      const l = left.getBoundingClientRect(), r = right.getBoundingClientRect();
      const x = (l.right - rect.left)*sx, y = (l.top + l.height/2 - rect.top)*sy;
      const end = (r.left - rect.left)*sx, bottom = (r.top + r.height/2 - rect.top)*sy;
      const mid = (x + end)/2;
      path.setAttribute('d', `M${x},${y} C${mid},${y} ${mid},${bottom} ${end},${bottom}`);
    }
  }
  const resize = new ResizeObserver(anchorLinks);
  resize.observe(svg);
  trackMinigameCleanup(() => resize.disconnect());

  function makeNode(wire, side) {
    const nd = document.createElement('button');
    nd.type = 'button';
    nd.className = 'wire-node';
    nd.style.setProperty('--wire-color', wire.value);
    nd.dataset.side = side;
    nd.dataset.color = wire.value;
    nd.setAttribute('aria-label', `${side} ${wire.name} wire terminal`);
    nd.textContent = wire.name.slice(0, 1).toUpperCase();
    nd.addEventListener('click', ()=>handleWireClick(nd));
    return nd;
  }

  left.forEach(c  => lCol.appendChild(makeNode(c,'left')));
  right.forEach(c => rCol.appendChild(makeNode(c,'right')));

  function handleWireClick(node) {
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
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      links.push({path,left:lN,right:rN});
      anchorLinks();
      path.setAttribute('stroke',lN.dataset.color); path.setAttribute('stroke-width','3');
      path.setAttribute('fill','none'); path.setAttribute('opacity','0.85');
      path.setAttribute('pathLength', '1');
      path.classList.add('wire-connection');
      svg.appendChild(path);
      selected = null;
      correct++;
      sfx(correct===n ? 'taskComplete' : 'patch');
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

  const replay=document.createElement('button');
  replay.type='button';
  replay.textContent='Replay sequence';
  replay.className='expedition-btn';
  replay.onclick=()=>{
    if(phase!=='input')return;
    playerSeq=[];
    showSeq();
  };
  el.append(replay);
  const grid=el.querySelector('#mem-grid');
  const status=el.querySelector('#mem-status');
  status.setAttribute('role','status');
  const onNumber=e=>{
    if(e.isComposing||e.repeat||e.altKey||e.ctrlKey||e.metaKey||!['1','2','3','4'].includes(e.key))return;
    if(document.documentElement.dataset.letters==='off')return;
    e.preventDefault();
    onPlayerClick(Number(e.key)-1);
  };
  document.addEventListener('keydown',onNumber);
  trackMinigameCleanup(()=>document.removeEventListener('keydown',onNumber));
  for (let i=0;i<GRID;i++) {
    const c=document.createElement('button');
    c.type='button';
    c.className='memory-cell';
    c.dataset.idx=i;
    c.setAttribute('aria-label', `Sequence cell ${i + 1}`);
    c.textContent = String(i + 1);
    c.addEventListener('click',()=>onPlayerClick(i));
    grid.appendChild(c);
  }

  // Keep playback inside this instrument. Closing it must also stop any
  // delayed feedback before the next instrument mounts in the same modal.
  const cells = [...grid.querySelectorAll('[data-idx]')];
  const pending = new Set();
  function later(ms, run) {
    const timer = setTimeout(() => {
      pending.delete(timer);
      run();
    }, ms);
    pending.add(timer);
  }
  trackMinigameCleanup(() => {
    pending.forEach(timer => clearTimeout(timer));
    pending.clear();
  });

  function showSeq() {
    phase = 'watch';
    replay.disabled=true;
    status.textContent = 'Watch the sequence...';
    cells.forEach(cell => cell.disabled = true);
    sequence.forEach((idx, step) => {
      later(600 + step * 560, () => {
        status.textContent=`Step ${step+1} · cell ${idx+1}`;
        cells[idx].classList.add('lit');
        later(380, () => cells[idx].classList.remove('lit'));
      });
    });
    later(600 + sequence.length * 560, () => {
      phase = 'input';
      replay.disabled=false;
      status.textContent = `Repeat (0/${sequence.length})`;
      cells.forEach(cell => cell.disabled = false);
    });
  }

  function onPlayerClick(idx) {
    if (phase !== 'input') return;
    // Decide immediately. Animation delays must never accept more input
    // after a mistake or a completed sequence.
    const cell = cells[idx];
    if (sequence[playerSeq.length] !== idx) {
      phase = 'retry';
      playerSeq = [];
      cells.forEach(button => button.disabled = true);
      cell.classList.add('miss');
      status.textContent = 'Wrong! Try again...';
      sfx('error');
      later(400, () => cell.classList.remove('miss'));
      later(1100, showSeq);
      return;
    }
    playerSeq.push(idx);
    cell.classList.add('hit');
    later(200, () => cell.classList.remove('hit'));
    sfx('click');
    if (playerSeq.length === sequence.length) {
      phase = 'done';
      replay.disabled=true;
      cells.forEach(button => button.disabled = true);
      status.textContent = 'Sequence complete!';
      sfx('taskComplete');
      later(600, () => isFake ? closeMinigame() : onSuccess());
    } else {
      status.textContent = `Repeat (${playerSeq.length}/${sequence.length})`;
    }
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
  const keypad=e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.repeat)return;
    const value=e.code==='Backspace'?'backspace':/^(Digit|Numpad)[0-9]$/.test(e.code)?e.code.slice(-1):'';
    if(value){e.preventDefault();el.querySelector('[data-k="'+value+'"]')?.click()}
  };
  document.addEventListener('keydown',keypad);
  trackMinigameCleanup(()=>document.removeEventListener('keydown',keypad));
  function updDisp(){ disp.textContent=(entered+'____').slice(0,4).split('').join(' '); }
  let checking = false;
  function checkCode(){
    checking = true;
    if (entered===code){
      sfx('taskComplete');
      disp.classList.add('is-success');
      const t=setTimeout(()=>{if(isFake)closeMinigame();else onSuccess();},400);
      trackMinigameCleanup(()=>clearTimeout(t));
    } else {
      sfx('error');
      disp.classList.add('is-error');
      const t = setTimeout(()=>{ checking=false; entered=''; updDisp(); disp.classList.remove('is-error'); },600);
      trackMinigameCleanup(()=>clearTimeout(t));
    }
  }
  el.querySelectorAll('[data-k]').forEach(btn=>{
    if (btn.disabled) return;
    btn.addEventListener('click',()=>{
      if (checking) return;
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
    <p class="minigame-instruction">Balance energy (${target-tol}–${target+tol}) and coolant (${92-target}–${108-target})</p>
    <div class="stab-zone" aria-hidden="true">
      <div id="stab-zone" class="stab-target"></div>
      <div id="stab-ind" class="stab-indicator"></div>
    </div>
    <input class="stab-slider" type="range" id="stab-sl" min="0" max="100" value="50" aria-label="Stability level">
    <output id="stab-val" class="stab-display" aria-live="polite">50</output>
    <label class="stab-cool-row"><span>Coolant</span>
      <input class="stab-slider" type="range" id="cool-sl" min="0" max="100" value="50">
      <output id="cool-val">50</output></label>
    <button type="button" id="stab-ok" class="minigame-confirm">Confirm calibration</button>
  </section>`;

  const zone=el.querySelector('#stab-zone'),ind=el.querySelector('#stab-ind');
  const sl=el.querySelector('#stab-sl'),val=el.querySelector('#stab-val');
  zone.style.left=(target-tol)+'%'; zone.style.width=(tol*2)+'%';

  sl.addEventListener('input',()=>{
    const v=parseInt(sl.value); val.textContent=v; ind.style.left=v+'%'; sfx('toggle');
  });
  ind.style.left='50%';

  const coolant=el.querySelector('#cool-sl');
  coolant.oninput=()=>{el.querySelector('#cool-val').textContent=coolant.value;};
  el.querySelector('#stab-ok').addEventListener('click',event=>{
    const v=parseInt(sl.value);
    if (Math.abs(v-target)<=tol && Math.abs(+coolant.value+target-100)<=tol){
      coolant.disabled=true;
      event.currentTarget.disabled = true;
      sl.disabled = true;
      val.classList.remove('is-error');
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

  const draw = () => {
    ring.style.strokeDashoffset = 276 * (1 - progress / total);
    const output = button.parentElement.querySelector('.charge');
    if (output) output.textContent = Math.round(progress * 100 / total) + '%';
  };
  const stopDrain = () => {
    if (drainInterval) clearInterval(drainInterval);
    drainInterval = null;
  };
  const stopHold = () => {
    if (holdInterval) clearInterval(holdInterval);
    holdInterval = null;
    button.classList.remove('holding');
    button.style.removeProperty('background');
    if (completed || progress <= 0 || drainInterval) return;
    drainInterval = setInterval(() => {
      progress = Math.max(0, progress - drainStep);
      draw();
      if (progress <= 0) stopDrain();
    }, STEP);
  };
  const toggleHold=document.documentElement.dataset.hold==='toggle';
  if(toggleHold)button.textContent='Start / stop';
  if(toggleHold)button.setAttribute('aria-description','Press to start. Press again to stop.');
  const release=()=>{if(!toggleHold)stopHold();};
  const startHold = (event) => {
    if(toggleHold&&holdInterval){event.preventDefault();stopHold();return;}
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
    if (event.key === ' ' || event.key === 'Enter') release();
  };

  button.addEventListener('pointerdown', startHold);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', stopHold);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('keydown', keyDown);
  button.addEventListener('keyup', keyUp);
  const suspend = () => { if (document.hidden) stopHold(); };
  button.addEventListener('blur', stopHold);
  window.addEventListener('blur', stopHold);
  document.addEventListener('visibilitychange', suspend);
  trackMinigameCleanup(() => {
    button.removeEventListener('blur', stopHold);
    window.removeEventListener('blur', stopHold);
    document.removeEventListener('visibilitychange', suspend);
    if (holdInterval) clearInterval(holdInterval);
    if (drainInterval) clearInterval(drainInterval);
    if (completionTimer) clearTimeout(completionTimer);
    holdInterval = drainInterval = completionTimer = null;
  });
}

function renderScanGame(el, onSuccess, isFake) {
  el.innerHTML=`<section class="hold-game scan-game">
    <p class="minigame-instruction">Choose the sample matching the reference, then hold to scan</p>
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
  const panel=document.createElement('div');
  panel.className='breaker samples';
  const reference=Math.floor(Math.random()*3);
  const caption=document.createElement('output');
  caption.textContent='Reference '+['▂▅▇','▅▂▇','▇▅▂'][reference];
  caption.setAttribute('aria-label','Reference '+['low mid high','mid low high','high mid low'][reference]);
  btn.disabled=true;
  btn.before(caption,panel);
  ['▂▅▇','▅▂▇','▇▅▂'].forEach((shape,i)=>{
    const choice=document.createElement('button');
    choice.type='button';choice.textContent=shape;
    choice.setAttribute('aria-label',['low mid high','mid low high','high mid low'][i]);
    choice.onclick=()=>{
      if(i!==reference){choice.disabled=true;el.querySelector('p').textContent='Different spectrum. Try another sample.';return}
      for(const b of panel.children)b.disabled=true;
      el.querySelector('p').textContent=document.documentElement.dataset.hold==='toggle'?'Matched. Press to scan.':'Matched. Hold to scan.';
      btn.disabled=false;btn.focus();
    };
    panel.append(choice);
  });
  bindHoldProgress({
    button: btn, ring, total: 3000, drainStep: 100,
    activeBackground: 'var(--surface2)',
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
    activeBackground: 'var(--surface2)',
    onComplete: isFake ? () => closeMinigame() : onSuccess,
  });
}

function killTarget() {
  if (G.role!=='parasite'||!G.isAlive) return;
  if (G.killCooldown>0) { toast(`Kill cooldown: ${G.killCooldown}s`,'warning'); return; }
  const target=window.RoomExplorer?.targetFor('kill');
  if(!target){window.RoomExplorer?.open();toast('Move beside a crew member to attack.','warning');return;}
  doKill(target.id);
}

window.doKill = function(targetId) {
  if(G.role!=='parasite'||!G.isAlive||G.killCooldown>0||!window.RoomExplorer?.nearby('kill').some(p=>p.id===targetId)){toast('Move closer to that player.','warning');return;}
  sfx('killConfirm');
  submitCrewAction('kill_player', { roomId: G.roomId, playerId: G.playerId, targetPlayerId: targetId });
};

// The acknowledgement releases the input lock. Only server events award results.
function clearCrewRequests(){
  crewRequests.clear();
  document.getElementById('crew-link-status')?.remove();
}
function resetCrewActivity(){
  clearCrewRequests();
  cancelCrewInteractGesture();
  clearTimeout(repairFade);
  G.isRepairing=false;
  document.getElementById('fix-progress')?.remove();
  updateSabotageProgressBar(null);
  closeSabotagePanel(false);
}
socket.on('disconnect',resetCrewActivity);
function submitCrewAction(action,payload){
  if(!socket.connected||G.phase!=='gameplay'||!G.isAlive||crewRequests.has(action))return false;
  const request=Symbol(action);
  crewRequests.set(action,request);
  if(!document.getElementById('crew-link-status')){
    const link=document.createElement('output');
    link.id='crew-link-status';
    link.innerHTML=window.RoleBriefing?.insignia(G.role,G.variant)||'';
    link.append(' Awaiting station…');
    document.getElementById('screen-game').append(link);
  }
  socket.timeout(8000).emit(action,payload,err=>{
    if(crewRequests.get(action)!==request)return;
    crewRequests.delete(action);
    if(!crewRequests.size)clearCrewRequests();
    if(err)toast('Station did not confirm. Check the console before retrying.','warning');
  });
  return true;
}

socket.on('kill_confirmed', (data) => {
  window.Incident?.effect(data.blocked?'blocked':'strike',data);
  if (data.blocked) { G.killCooldown = data.cooldownSeconds || 45; G.killCooldownMax = G.killCooldown; startKillCooldown(); renderActionBar(); toast('Attack blocked by a Medic shield.','warning'); return; }
  G.killCooldown=data.cooldownSeconds||45; G.killCooldownMax=G.killCooldown;
  startKillCooldown(); toast('Target eliminated','success'); renderActionBar();
});

socket.on('you_were_killed', (data) => {
  if (!G.isAlive || G.phase!=='gameplay') return;
  window.Incident?.effect('loss',data);
  window.RoleBriefing?.end();
  finishMeetingRequest();
  cancelCrewInteractGesture();
  G.isRepairing = false;
  hideFixProgress(false, true);
  resetTaskSession(); closeMinigame(false);
  window.RoomExplorer?.close(false);
  G.isAlive=false; G.tasks=[]; G.completedTasks=[]; if(G.map) G.map.vents=[]; sfx('killConfirm'); if(!window.Incident)toast('You were killed!','error',6000);
  updateChatConnectionState();
  initDeadOverlay(); updateHUD(); updateTaskBar(); renderActionBar(); updateTaskPanel(); renderStationMap();
  saveGameState();
});

socket.on('you_were_ejected', () => {
  if (!G.isAlive) return;
  finishMeetingRequest();
  cancelCrewInteractGesture();
  G.isRepairing = false;
  hideFixProgress(false, true);
  resetTaskSession(); closeMinigame(false);
  window.RoomExplorer?.close(false);
  G.isAlive=false; G.tasks=[]; G.completedTasks=[]; if(G.map) G.map.vents=[]; toast('You were ejected!','error',5000);
  updateChatConnectionState();
  initDeadOverlay(); updateHUD(); updateTaskBar(); renderActionBar(); updateTaskPanel();
  saveGameState();
});

socket.on('dead_chat_enabled', () => {});
socket.on('medic_save', (data) => {
  window.Incident?.effect('blocked',data);
  toast('The Medic saved you!','success',5000);
  addClueEvent('save', `Medic shield blocked an attack in ${data.attackerRoom || G.currentRoom}`, data.t);
});
socket.on('parasite_kill_update', () => {});

socket.on('medic_protect_confirmed', (data) => {
  G.medicUsed = true;
  renderActionBar(); saveGameState();
  toast(`You are protecting ${data.targetName}`,'success');
});
function formatVisitEntry(v) {
  const secs = Number.isFinite(Number(v?.secondsAgo)) ? Number(v.secondsAgo) : 0;
  if (v?.signal === 'hatch') return `Hatch vibration (${secs}s ago) [VENT]`;
  const name = String(v?.playerName || 'Unknown');
  if (v?.signal === 'unstable') return `${name} (${secs}s ago) [UNSTABLE SEAL]`;
  return `${name} (${secs}s ago)`;
}

socket.on('inspect_room_result', (data) => {
  G.detectiveUsed = true;
  renderActionBar(); saveGameState();
  const visits=(Array.isArray(data.visits) ? data.visits : []).map(formatVisitEntry).join(', ')||'No recent activity';
  toast(`Partial transit log · ${data.room} — ${visits}`,'info',7000);
  addClueEvent('inspect', `${data.room}: ${visits}`, data.t, data.room);
});

socket.on('camera_result', (data) => {
  cancelCrewInteractGesture();
  startCameraCooldown(data.cooldownSeconds || 15);
  const visits=(Array.isArray(data.visits) ? data.visits : []).map(formatVisitEntry).join(', ')||'No activity detected';
  toast(`Camera feed: ${data.room} - ${visits}`,'info',7000);
  addClueEvent('camera', `${data.room}: ${visits}`, data.t, data.room);
});

socket.on('body_cleaned', (data) => {
  window.Incident?.effect('clean',data);
  if (data.cleanedById === G.playerId) G.janitorUsed = true;
  if (G.bodyDecayTimers[data.bodyId]) { clearTimeout(G.bodyDecayTimers[data.bodyId]); delete G.bodyDecayTimers[data.bodyId]; }
  G.visibleBodies = G.visibleBodies.filter(b => b.bodyId !== data.bodyId);
  toast(`Body cleaned in ${data.room}!`, 'warning', 4000);
  addClueEvent('cleanup', `You removed evidence in ${data.room}`, data.t, data.room);
  renderStationMap(); renderActionBar();
});

socket.on('clue_event', (data) => {
  addClueEvent(data.type, data.text, data.t);
});

function startKillCooldown() {
  if (G.killCooldownTimer) clearInterval(G.killCooldownTimer);
  const readyAt = Date.now() + G.killCooldown * 1000;
  G.killCooldownTimer=setInterval(()=>{
    G.killCooldown=Math.max(0, Math.ceil((readyAt - Date.now()) / 1000)); renderActionBar();
    if (G.killCooldown<=0){ clearInterval(G.killCooldownTimer); G.killCooldownTimer=null; toast('Kill ready!','info'); sfx('notify'); }
  },1000);
}

function updateKillCooldownRing() {
  const badge=document.getElementById('kill-cooldown');
  if (!badge) return;
  if (G.killCooldown>0 && G.killCooldownMax>0) {
    const R=15.9, CIRC=2*Math.PI*R;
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

function reportBody(bodyId) {
  const b=bodyId?window.RoomExplorer?.nearbyBodies('report').find(b=>b.bodyId===bodyId):window.RoomExplorer?.bodyTargetFor('report');
  if (!b){toast('Move closer to the body.','warning');return;}
  if (!beginMeetingRequest('report_body')) return;
  sfx('bodyReport');
  socket.emit('report_body', { roomId: G.roomId, playerId: G.playerId, bodyId: b.bodyId });
}

function callMeeting() {
  if(window.RoomExplorer&&!RoomExplorer.canAt('meeting',RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom,G.map.id),'meeting'))){RoomExplorer.goToAction('meeting',null,()=>toast('At the emergency panel. Press Meeting to call.','info'));return;}
  if (!beginMeetingRequest('call_emergency')) return;
  sfx('click');
  socket.emit('call_emergency', { roomId: G.roomId, playerId: G.playerId });
}

let pendingMeetingRequest = null;
let meetingRequestTimer;

function beginMeetingRequest(event) {
  if (pendingMeetingRequest || _gameExitPending || G.phase !== 'gameplay') return false;
  if (!socket.connected) { toast('Reconnect before calling the crew.', 'warning'); return false; }
  pendingMeetingRequest = event;
  crewInteractGesture();
  loading.begin('meeting', {roomCode: G.roomId});
  meetingRequestTimer = setTimeout(() => {
    finishMeetingRequest();
    toast('The station did not confirm the hearing. Try again.', 'error');
  }, 5000);
  return true;
}

function finishMeetingRequest() {
  cancelCrewInteractGesture();
  clearTimeout(meetingRequestTimer);
  pendingMeetingRequest = null;
  loading.end('meeting');
}

const FIX_LOC = window.StationRules?.repairMap?.() || { lights:'Lab', reactor:'Reactor', doors:'Security', comms:'Communications' };
let selectedSabotageType = 'reactor';
const SABOTAGE_DESCRIPTIONS = {
  lights: ['Lights Sabotage', 'Cut power and limit crew visibility.', 'Sabotage Lights'],
  reactor: ['Reactor Sabotage', 'Initiate a reactor meltdown. Crewmates must stop it before it’s too late.', 'Sabotage Reactor'],
  doors: ['Door Sabotage', 'Seal station doors to split the crew and trap them in separate rooms.', 'Sabotage Doors'],
  comms: ['Communications Sabotage', 'Interrupt crew chat and emergency help requests.', 'Sabotage Communications'],
};
function selectSabotage(type) {
  if (!SABOTAGE_DESCRIPTIONS[type]) return;
  selectedSabotageType = type;
  document.querySelectorAll('#sabotage-panel .sab-btn').forEach((button) => {
    const selected = button.dataset.type === type;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const [title, description, action] = SABOTAGE_DESCRIPTIONS[type];
  const titleEl = document.getElementById('sabotage-detail-title');
  const descriptionEl = document.getElementById('sabotage-detail-description');
  const actionEl = document.getElementById('sabotage-confirm-label');
  const iconEl = document.getElementById('sabotage-detail-icon');
  if (titleEl) titleEl.textContent = title;
  if (descriptionEl) descriptionEl.textContent = description+' Repair site: '+FIX_LOC[type]+'.';
  if (actionEl) actionEl.textContent = action;
  const layout=window.StationMapGeometry?.layouts[G.map?.id];
  if(iconEl && layout && G.map?.adjacency && G.role==='parasite' && G.isAlive)
    iconEl.innerHTML=window.stationNetwork?.(layout,G.map.adjacency,FIX_LOC[type])||'';

}
function confirmSelectedSabotage() {
  triggerSabotage(selectedSabotageType);
}
function positionMissionPanels() {
  const screen = document.getElementById('screen-game');
  if (!screen?.classList.contains('active') || !window.matchMedia('(min-width: 769px)').matches) return;
  const sidebar = document.getElementById('side-panel');
  const body = screen.querySelector('.game-body');
  const dock = document.getElementById('action-controls')?.getBoundingClientRect();
  if (!sidebar || !body || !dock) return;
  const origin = screen.getBoundingClientRect();
  const bodyBox = body.getBoundingClientRect();
  const bodyStyle = getComputedStyle(body);
  const top = bodyBox.top + parseFloat(bodyStyle.paddingTop);
  const railLeft = bodyBox.right - parseFloat(bodyStyle.paddingRight) - sidebar.offsetWidth;
  screen.style.setProperty('--mission-panel-left', `${railLeft - origin.left}px`);
  screen.style.setProperty('--mission-panel-top', '100px');
  screen.style.setProperty('--mission-panel-width', `${sidebar.offsetWidth}px`);
  screen.style.setProperty('--mission-panel-height', `${Math.max(160, origin.height - 116)}px`);
  screen.style.setProperty('--mission-actions-space', `${origin.bottom - dock.top + 16}px`);
  const map = document.getElementById('station-map');
  const legend = screen.querySelector('.map-legend');
  if (map && legend) {
    const mapStyle = getComputedStyle(map);
    const legendStyle = getComputedStyle(legend);
    const available = dock.top - top - 24
      - parseFloat(mapStyle.marginTop) - legend.getBoundingClientRect().height - parseFloat(legendStyle.marginTop);
    screen.style.setProperty('--mission-map-height', `${Math.max(innerHeight <= 800 ? 360 : 440, available)}px`);
  }
}
const missionPanelObserver = new ResizeObserver(positionMissionPanels);
['.hud-left', '.hud-tabs', '.game-body', '.station-wrap', '#action-controls'].forEach(selector => {
  const node = document.querySelector(selector);
  if (node) missionPanelObserver.observe(node);
});
window.addEventListener('resize', () => { syncScreenAudio(); positionMissionPanels(); });

function sabotageAvailable() {
  const coolingDown = Number.isFinite(G.sabotageReadyUntilPerf)
    ? performance.now() < G.sabotageReadyUntilPerf
    : G.sabotageReadyAt > Date.now();
  return socket.connected && G.phase==='gameplay' && G.isAlive && G.role==='parasite'
    && !G.activeSabotage && !coolingDown;
}
function openSabotagePanel() {
  if(!sabotageAvailable())return;
  const panel = document.getElementById('sabotage-panel');
  const trigger = document.getElementById('btn-sabotage');
  if (!panel || !panel.classList.contains('hidden')) return;
  selectSabotage('reactor');
  setChatOpen(false, false);
  _sabotageOpenedConsole = !isMobileGameLayout() && !desktopConsoleOpen;
  if (_sabotageOpenedConsole) setDesktopConsoleOpen(true);

  _sabotageReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : trigger;
  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden', 'false');
  panel.inert = false;
  setHudTabState();
  positionMissionPanels();
  trigger?.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => panel.querySelector('button:not(:disabled)')?.focus());
}
let _sabotageReturnFocus = null;
let _sabotageOpenedConsole = false;
function closeSabotagePanel(restoreFocus = true) {
  const panel = document.getElementById('sabotage-panel');
  if (!panel || panel.classList.contains('hidden')) return false;
  panel.classList.add('hidden');
  panel.setAttribute('aria-hidden', 'true');
  panel.inert = true;
  document.getElementById('sabotage-detail-icon')?.replaceChildren();
  if (_sabotageOpenedConsole) setDesktopConsoleOpen(false);
  _sabotageOpenedConsole = false;
  setHudTabState();
  document.getElementById('btn-sabotage')?.setAttribute('aria-expanded', 'false');
  if (restoreFocus && _sabotageReturnFocus) restoreHudFocus(_sabotageReturnFocus);
  _sabotageReturnFocus = null;
  return true;
}
function triggerSabotage(type) {
  closeSabotagePanel();
  if(!sabotageAvailable()||!Object.hasOwn(SABOTAGE_DESCRIPTIONS,type))return;
  if(window.RoomExplorer&&!RoomExplorer.canAt('sabotage',RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom,G.map.id),'sabotage'))){RoomExplorer.goToAction('sabotage',null,()=>triggerSabotage(type));return;}
  submitCrewAction('trigger_sabotage', { roomId: G.roomId, playerId: G.playerId, sabotageType: type });
}

function remainingFromServer(data, fallbackDuration = 0) {
  if (typeof data?.remainingMs === 'number' && Number.isFinite(data.remainingMs)) return Math.max(0, data.remainingMs);
  if (typeof data?.endsAt === 'number' && Number.isFinite(data.endsAt) && typeof data?.serverNow === 'number' && Number.isFinite(data.serverNow)) {
    return Math.max(0, data.endsAt - data.serverNow);
  }
  if (typeof data?.endsAt === 'number' && Number.isFinite(data.endsAt)) return Math.max(0, data.endsAt - Date.now());
  return Math.max(0, Number(fallbackDuration) || 0);
}

function setSabotageCooldownFromServer(data, fallbackDuration = 45000) {
  const remaining = typeof data?.sabotageCooldownRemainingMs === 'number' && Number.isFinite(data.sabotageCooldownRemainingMs)
    ? Math.max(0, data.sabotageCooldownRemainingMs)
    : typeof data?.readyAt === 'number' && Number.isFinite(data.readyAt) && typeof data?.serverNow === 'number' && Number.isFinite(data.serverNow)
      ? Math.max(0, data.readyAt - data.serverNow)
      : typeof data?.readyAt === 'number' && Number.isFinite(data.readyAt)
        ? Math.max(0, data.readyAt - Date.now())
        : Math.max(0, Number(fallbackDuration) || 0);
  G.sabotageReadyUntilPerf = performance.now() + remaining;
  G.sabotageReadyAt = Date.now() + remaining;
}

function sabotageLabel(type) {
  return { lights: 'Lights', reactor: 'Reactor', doors: 'Doors', comms: 'Communications' }[type] || 'Station system';
}

function sabotageResolutionMessage(data) {
  const reason = ['fixed', 'expired', 'reset'].includes(data?.reason) ? data.reason : 'fixed';
  if (reason === 'reset') return null;
  const type = data?.type;
  if (reason === 'expired') {
    const expiredText = {
      lights: 'Lights restored automatically',
      doors: 'Doors unlocked automatically',
      comms: 'Communications restored automatically',
    }[type];
    return { msg: expiredText || `${sabotageLabel(type)} restored automatically`, tone: 'info' };
  }
  const fixer = typeof data?.fixedBy === 'string' && data.fixedBy.trim() ? data.fixedBy.trim() : '';
  const suffix = data?.assisted ? ' (team repair)' : '';
  const actionText = {
    reactor: fixer ? `Reactor stabilized by ${fixer}${suffix}` : `Reactor stabilized${suffix}`,
    lights: fixer ? `Lights fixed by ${fixer}${suffix}` : `Lights fixed${suffix}`,
    doors: fixer ? `Doors unlocked by ${fixer}${suffix}` : `Doors unlocked${suffix}`,
    comms: fixer ? `Communications restored by ${fixer}${suffix}` : `Communications restored${suffix}`,
  }[type];
  return {
    msg: actionText || (fixer ? `${sabotageLabel(type)} fixed by ${fixer}${suffix}` : `${sabotageLabel(type)} fixed${suffix}`),
    tone: 'success',
  };
}

function clearStaleSabotageAlarmFeedback() {
  const feedback = document.getElementById('action-feedback');
  if (!feedback || feedback.hidden || !G.lastSabotageAlarmText) return;
  if (feedback.dataset.message === G.lastSabotageAlarmText) {
    clearTimeout(actionFeedbackTimer);
    actionFeedbackTimer = null;
    feedback.hidden = true;
    delete feedback.dataset.priority;
    delete feedback.dataset.message;
  }
}

socket.on('sabotage_triggered', (data) => {
  G.sabotageMotionUntil = Date.now() + 1800;
  setSabotageCooldownFromServer(data, 45000);
  G.activeSabotage = {
    type: data.type,
    name: data.name,
    startedAt: data.startedAt,
    endsAt: data.endsAt,
    duration: data.duration,
  };
  closeSabotagePanel(false);
  updateSabotageBanner(); renderActionBar(); renderStationMap();
  updateChatConnectionState();
  saveGameState();
  const alarmMsg = data.type === 'reactor' ? 'REACTOR MELTDOWN - Fix immediately!' : `${data.name} sabotage!`;
  G.lastSabotageAlarmText = alarmMsg;
  if (data.type==='reactor') { sfx('reactorMeltdown'); toast(alarmMsg,'error',6000); }
  else { sfx('sabotageAlarm'); toast(alarmMsg,'error',5000); }
});

function clearAllSabotageFx() {
  document.querySelector('.lights-out-overlay')?.classList.remove('active');
  document.querySelector('.comms-glitch-overlay')?.classList.remove('active');
  stopReactorCountdown();
}
function applySabotageResolution(data) {
  const type = data?.type || G.activeSabotage?.type;
  if (type === 'doors') Object.keys(G.doors).forEach(k => G.doors[k] = false);
  G.activeSabotage = null;
  clearAllSabotageFx();
  updateSabotageBanner();
  renderActionBar();
  renderStationMap();
  updateChatConnectionState();
  saveGameState();
  const notice = sabotageResolutionMessage({ ...data, type });
  clearStaleSabotageAlarmFeedback();
  G.lastSabotageAlarmText = '';
  if (notice) toast(notice.msg, notice.tone);
}
socket.on('sabotage_cleared', (data) => applySabotageResolution(data));

socket.on('lights_out',      () => { sfx('doorsLocked'); document.querySelector('.lights-out-overlay')?.classList.add('active'); });
socket.on('lights_restored', () => { document.querySelector('.lights-out-overlay')?.classList.remove('active'); });

socket.on('reactor_meltdown',   (d) => { startReactorCountdown(remainingFromServer(d, d?.duration || 45000)); syncReactorAudioLoop(); });
socket.on('reactor_stabilized', ()  => { stopReactorCountdown(); });
socket.on('reactor_exploded',   ()  => { clearStaleSabotageAlarmFeedback(); G.lastSabotageAlarmText = ''; stopReactorCountdown(); });

socket.on('doors_locked',   (d) => { sfx('doorsLocked'); (d.rooms||[]).forEach(r=>G.doors[r]=true); renderStationMap(); saveGameState(); });
socket.on('doors_unlocked', ()  => { Object.keys(G.doors).forEach(k=>G.doors[k]=false); renderStationMap(); saveGameState(); });

socket.on('comms_down',     () => { sfx('commsDown'); document.querySelector('.comms-glitch-overlay')?.classList.add('active'); });
socket.on('comms_restored', () => { document.querySelector('.comms-glitch-overlay')?.classList.remove('active'); });

socket.on('station_event_warning', (data) => {
  if (!data?.id) return;
  G.stationEvent = { ...data, phase: 'warning' };
  updateEventBanner();
  startEventCountdown(remainingFromServer(data, data.warningMs || 5000));
  toast(`Warning: ${data.label || 'Station event'} incoming`, 'warning', 4000);
});

socket.on('station_event_started', (data) => {
  if (!data?.id) return;
  G.stationEvent = { ...data, phase: 'active' };
  if (data.doors && typeof data.doors === 'object') G.doors = data.doors;
  updateEventBanner();
  startEventCountdown(remainingFromServer(data, data.durationMs || 12000));
  renderStationMap();
  updateChatConnectionState();
  renderActionBar();
  toast(`${data.label || 'Station event'} active`, 'warning', 4500);
});

socket.on('station_event_cleared', (data) => {
  const prev = G.stationEvent;
  G.stationEvent = null;
  stopEventCountdown();
  if (data?.doors && typeof data.doors === 'object') G.doors = data.doors;
  updateEventBanner();
  renderStationMap();
  updateChatConnectionState();
  renderActionBar();
  if (prev && data?.reason === 'expired') toast(`${prev.label || 'Station event'} cleared`, 'info', 3500);
});

function fixSabotage() {
  if (!G.activeSabotage || G.isRepairing || G.role!=='human' || !G.isAlive || G.phase!=='gameplay') return;
  if (G.currentRoom!==FIX_LOC[G.activeSabotage.type]) { toast(`Go to ${FIX_LOC[G.activeSabotage.type]} to fix!`,'warning'); return; }
  if(window.RoomExplorer&&!RoomExplorer.canAt('fix',RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom,G.map.id),'fix'))){RoomExplorer.goToAction('fix',null,fixSabotage);return;}
  submitCrewAction('fix_sabotage', { roomId: G.roomId, playerId: G.playerId, sabotageType: G.activeSabotage.type });
}

socket.on('fix_progress_start',  () => { G.isRepairing=true;sfx('moveStart'); showFixProgress(0);renderActionBar(); });
socket.on('fix_progress_update', d => {
  if(!G.isRepairing || !d)return;
  updateFixProgress(d.progress);
  const tag=document.querySelector('#fix-progress .move-progress-label');
  if(tag)tag.textContent=(d.assisted?'TEAM REPAIR':'REPAIRING')+' · '+d.rate+'×';
  updateSabotageProgressBar(d.progress);
});
socket.on('fix_completed',       () => { cancelCrewInteractGesture();G.isRepairing=false;sfx('taskComplete'); hideFixProgress(true);renderActionBar(); });
socket.on('fix_progress_cancelled',d=>{cancelCrewInteractGesture();G.isRepairing=false;hideFixProgress();toast(d.message||'Repair interrupted','warning');renderActionBar();});

let repairFade;
function showFixProgress(pct) {
  clearTimeout(repairFade);
  let el=document.getElementById('fix-progress');
  if (!el) {
    el=document.createElement('div'); el.id='fix-progress'; el.className='move-progress';
    el.innerHTML='<div class="move-progress-fill" id="fix-progress-fill"></div><span class="move-progress-label">REPAIRING...</span>';
    document.getElementById('screen-game')?.appendChild(el);
  }
  el.querySelector('.move-progress-label').textContent='REPAIRING...';
  el.style.display='flex';
  const f=document.getElementById('fix-progress-fill'); if(f) f.style.width=(pct||0)+'%';
}
function updateFixProgress(pct) {
  if (typeof pct!=='number') return;
  const f=document.getElementById('fix-progress-fill'); if(f) f.style.width=Math.min(100,pct)+'%';
}
function hideFixProgress(completed=false, immediate=false) {
  if(completed)updateFixProgress(100);
  clearTimeout(repairFade);
  if(immediate){const el=document.getElementById('fix-progress'); if(el) el.style.display='none';}
  else repairFade=setTimeout(()=>{const el=document.getElementById('fix-progress'); if(el) el.style.display='none';},200);
  updateSabotageProgressBar(null);
}
function updateSabotageProgressBar(pct) {
  const wrap=document.getElementById('sabotage-progress');
  const fill=document.getElementById('sabotage-progress-fill');
  if (!wrap||!fill) return;
  if (typeof pct==='number') { wrap.style.display='block'; fill.style.width=Math.min(100,pct)+'%'; wrap.setAttribute('aria-valuenow',Math.min(100,Math.round(pct))); }
  else { wrap.style.display='none'; fill.style.width='0%'; }
}

function setHudTabState() {
  const selected = document.querySelector('.panel-tabs .tab.active')?.dataset.panel || 'tasks';
  const expanded = (isMobileGameLayout()
    ? document.getElementById('side-panel')?.classList.contains('open') : desktopConsoleOpen)
    && document.getElementById('sabotage-panel')?.classList.contains('hidden');
  document.querySelectorAll('.hud-tab').forEach(tab => {
    const active = tab.dataset.panel === 'chat'
      ? isChatOpen()
      : expanded && (tab.dataset.panel === 'console' || tab.dataset.panel === selected);
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-expanded', String(!!active));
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
  const readyAt = Date.now() + G.cameraCooldown * 1000;
  G.cameraCooldownTimer = setInterval(() => {
    G.cameraCooldown = Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
    renderActionBar();
    if (!G.cameraCooldown) {
      stopCameraCooldown();
      saveGameState();
      toast('Cameras ready!', 'info');
    }
  }, 1000);
}

function isChatOpen() {
  return document.getElementById('chat-panel')?.open === true;
}

function isFocusableVisible(el) {
  if (!el || !el.isConnected || el.disabled) return false;
  if (el.closest('[inert], [hidden], [aria-hidden="true"], details:not([open]) > :not(summary)')) return false;
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none') return false;
  return typeof el.checkVisibility === 'function'
    ? el.checkVisibility({ checkVisibilityCSS: true })
    : el.getClientRects().length > 0;
}

function restoreHudFocus(preferred) {
  if (!document.getElementById('screen-game')?.classList.contains('active')) return;
  const exploring = document.getElementById('screen-game')?.classList.contains('room-exploring');
  const candidates = [
    preferred,
    exploring ? document.getElementById('btn-actions') : null,
    exploring ? document.querySelector('#flight-controls .map-key') : null,
    exploring ? document.querySelector('#room-interior .interior-walk-surface') : null,
    document.querySelector('.hud-tab[data-panel="console"]'),
    document.getElementById('btn-actions'),
    document.querySelector('#station-map .room-cell.current'),
  ];
  for (const el of candidates) {
    if (isFocusableVisible(el)) {
      el.focus({ preventScroll: true });
      return;
    }
  }
}

function finishChatClose(panel, restoreFocus) {
  chatCloseMotion = null;
  panel.close();
  panel.removeAttribute('data-closing');
  if (restoreFocus && document.getElementById('screen-game')?.classList.contains('active') &&
      (!document.activeElement?.closest('#screen-game') || !isFocusableVisible(document.activeElement))) {
    restoreHudFocus(document.querySelector('.hud-tab[data-panel="chat"]'));
  }
  setHudTabState();
}

function setChatOpen(open, restoreFocus = true) {
  const panel = document.getElementById('chat-panel');
  if (!panel || panel.open === open) return;
  if (!open) {
    if (!restoreFocus || prefersReducedMotion()) {
      finishChatClose(panel, restoreFocus);
      return;
    }
    if (chatCloseMotion) return;
    panel.setAttribute('data-closing', '');
    const motion = panel.getAnimations().find(animation => animation.transitionProperty === 'transform');
    if (!motion) {
      finishChatClose(panel, restoreFocus);
      return;
    }
    chatCloseMotion = motion;
    const finish = () => { if (chatCloseMotion === motion) finishChatClose(panel, restoreFocus); };
    motion.finished.then(finish, finish);
    return;
  }

  if (G.phase !== 'gameplay' || loading.visible || !panel.closest('.screen.active:not(.fade-out)') ||
      G.activeTaskId || G.pendingTaskId || document.querySelector('#game-exit-dialog:not(.hidden), .action-picker-overlay:not(.is-closing)')) return;
  closeCommandMenu(false);
  closeEvidence(false, true);
  closeSabotagePanel(false);
  closeGamePanel(false);
  if (desktopConsoleOpen) setDesktopConsoleOpen(false);
  toggleAudioSettingsPanel(false);
  window.RoomExplorer?.cancelQueuedAction();
  chatUnreadCount = 0;
  syncChatBadge();
  updateChatConnectionState();
  panel.showModal();
  const input = document.getElementById('chat-input');
  (input && !input.disabled ? input : panel.querySelector('.chat-close'))?.focus({preventScroll: true});
  scrollChatToBottom();
  setHudTabState();
}

function toggleChat() {
  setChatOpen(!isChatOpen());
}

const chatDialog = document.getElementById('chat-panel');
let chatBackdropPressed = false;

function hitChatBackdrop(event) {
  if (event.target !== chatDialog || !chatDialog.open) return false;
  const bounds = chatDialog.getBoundingClientRect();
  return event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom;
}

chatDialog.addEventListener('pointerdown', event => {
  if (event.isPrimary) chatBackdropPressed = event.button === 0 && hitChatBackdrop(event);
});
chatDialog.addEventListener('pointercancel', () => { chatBackdropPressed = false; });
chatDialog.addEventListener('click', event => {
  const dismiss = chatBackdropPressed && event.detail > 0 && hitChatBackdrop(event);
  chatBackdropPressed = false;
  if (!dismiss) return;
  event.preventDefault();
  event.stopPropagation();
  setChatOpen(false);
});
chatDialog.addEventListener('cancel', event => {
  event.preventDefault();
  setChatOpen(false);
});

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
  if (chatCloseMotion) return false;
  const inp = document.getElementById('chat-input');
  const msg = inp?.value.trim();
  if (!msg || pendingChatMessage) return false;
  if (!isCrewChatAvailable()) {
    updateChatConnectionState();
    return false;
  }

  setChatDeliveryError();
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
    const error = 'Message not delivered. Try again.';
    restorePendingChatMessage(msg, error);
    if (!isChatOpen()) toast(error, 'error');
  }, CHAT_DELIVERY_TIMEOUT_MS);
  updateChatConnectionState();
  return false;
}

let pendingMeetingChat = null;
function sendMeetingChat() {
  if(!isCrewChatAvailable()){
    toast('Radio unavailable. Your draft is still here.','warning');
    return;
  }
  const inp=document.getElementById('meeting-chat-input');
  const msg=inp?.value.trim(); if (!msg) return;
  const clientMessageId = makeChatMessageId();
  pendingMeetingChat = { id: clientMessageId, message: msg };
  inp.value='';
  updateChatCounter(inp, 'meeting-char-count');
  const event = !G.isAlive ? 'dead_chat_message' : 'chat_message';
  socket.emit(event, { roomId: G.roomId, playerId: G.playerId, message: msg, clientMessageId });
}

socket.on('chat_message', (data) => {
  if(!G.isAlive)return;
  if (data.playerId === G.playerId && data.clientMessageId === pendingMeetingChat?.id) pendingMeetingChat = null;
  if (data.playerId === G.playerId && data.clientMessageId === pendingChatMessage?.id) {
    markChatMessageDelivered(data.clientMessageId);
    clearPendingChatMessage();
  }
  markChatUnread(data); addChat(data); sfx('notify');
});
socket.on('dead_chat_message', (data) => {
  if(G.isAlive)return;
  if (data.playerId === G.playerId && data.clientMessageId === pendingMeetingChat?.id) pendingMeetingChat = null;
  if (data.playerId === G.playerId && data.clientMessageId === pendingChatMessage?.id) {
    markChatMessageDelivered(data.clientMessageId);
    clearPendingChatMessage();
  }
  markChatUnread(data); addChat({ ...data, isDead: true });
});
socket.on('chat_delivered', (data) => {
  if (pendingMeetingChat && data?.clientMessageId === pendingMeetingChat.id) pendingMeetingChat = null;
  if (!pendingChatMessage || data?.clientMessageId !== pendingChatMessage.id) return;
  markChatMessageDelivered(data.clientMessageId);
  clearPendingChatMessage();
});

function appendChatMessage(container, data) {
  const color = playerColorById(data.playerId);
  const isMe = data.playerId === G.playerId;
  const time = new Date(data.timestamp ?? Date.now()).toLocaleTimeString('en-GB-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: false });

  const existing = data.clientMessageId
    ? [...container.querySelectorAll('[data-client-message-id]')]
      .find((element) => element.dataset.clientMessageId === data.clientMessageId &&
        element.closest('[data-pid]')?.dataset.pid === String(data.playerId))
    : null;
  if (existing) {
    existing.classList.remove('is-pending');
    return;
  }

  const last = container.lastElementChild;
  const grouped = last && last.dataset && last.dataset.pid === String(data.playerId)
    && last.dataset.dead === String(!!data.isDead) && !last.dataset.system;

  if (grouped) {
    const bubbles = last.querySelector('.chat-bubbles');
    const row = document.createElement('div');
    row.className = 'chat-bubble' + (data.pending ? ' is-pending' : '');
    if (data.clientMessageId) row.dataset.clientMessageId = data.clientMessageId;
    row.innerHTML = `${data.proximity ? '<span class="chat-local-tag">local</span> ' : ''}<span class="chat-text" dir="auto">${esc(data.message)}</span>`;
    bubbles.appendChild(row);
    last.querySelector('.chat-time').textContent = time;
    return;
  }

  const wrap = document.createElement('div');
  wrap.className = 'chat-msg' + (data.isDead ? ' dead' : '') + (isMe ? ' mine' : '') + (data.pending ? ' is-pending' : '');
  wrap.dataset.pid = String(data.playerId);
  wrap.dataset.dead = String(!!data.isDead);
  if (data.clientMessageId) wrap.dataset.clientMessageId = data.clientMessageId;
  wrap.innerHTML = `
    <div class="chat-avatar">${flightSuit(color, data.playerId)}</div>
    <div class="chat-content">
      <div class="chat-meta">
        <span class="chat-name" style="color:${color}">${esc(data.playerName)}</span>
        ${data.isDead ? `<span class="chat-dead-tag" title="Sent from beyond">${icon('skull', 11)}</span>` : ''}
        <span class="chat-time" dir="ltr">${time}</span>
      </div>
      <div class="chat-bubbles">
        <div class="chat-bubble">${data.proximity ? '<span class="chat-local-tag">local</span> ' : ''}<span class="chat-text" dir="auto">${esc(data.message)}</span></div>
      </div>
    </div>`;
  container.appendChild(wrap);
}

function addChat(data) {
  const gameChatEl = document.getElementById('chat-messages');
  if (gameChatEl) {
    const nearBottom = gameChatEl.scrollHeight - gameChatEl.scrollTop - gameChatEl.clientHeight < 60;
    appendChatMessage(gameChatEl, data);
    if (nearBottom || data.playerId === G.playerId) gameChatEl.scrollTop = gameChatEl.scrollHeight;
    else bumpUnreadIndicator(gameChatEl);
  }
  const meetEl = document.getElementById('meeting-messages');
  if (meetEl) {
    const follow=meetEl.scrollHeight-meetEl.scrollTop-meetEl.clientHeight<48;
    appendChatMessage(meetEl,data);
    window.Incident?.speak(data.playerId);
    if(follow || data.playerId===G.playerId)meetEl.scrollTop=meetEl.scrollHeight;
    else window.dispatchEvent(new Event('meeting-unread'));
  }
}

function bumpUnreadIndicator(container) {
  const wrap = container.closest('.chat-panel');
  const jump = wrap?.querySelector('.chat-jump-latest');
  if (jump) jump.classList.remove('hidden');
}
window.scrollChatToBottom = function scrollChatToBottom() {
  const el = document.getElementById('chat-messages');
  if (el) el.scrollTop = el.scrollHeight;
  const jump = document.querySelector('.chat-jump-latest');
  if (jump && document.activeElement === jump) el?.focus({preventScroll: true});
  jump?.classList.add('hidden');
};

function isMobileGameLayout() {
  return window.matchMedia('(max-width: 768px)').matches;
}

let desktopConsoleOpen = false;
function setDesktopConsoleOpen(open, restoreFocus = false) {
  desktopConsoleOpen = !!open;
  const screen = document.getElementById('screen-game');
  const panel = document.getElementById('side-panel');
  const trigger = document.querySelector('.hud-tab[data-panel="console"]');
  const focusInside = panel?.contains(document.activeElement);
  const focusOnTrigger = document.activeElement === trigger;
  screen?.classList.toggle('console-open', desktopConsoleOpen);
  if (!isMobileGameLayout() && panel) {
    panel.inert = !desktopConsoleOpen;
    panel.setAttribute('aria-hidden', String(!desktopConsoleOpen));
    if (open && focusOnTrigger) requestAnimationFrame(() => requestAnimationFrame(() => {
      if (desktopConsoleOpen && !isMobileGameLayout()
        && (document.activeElement === document.body || document.activeElement === trigger)) {
        panel.querySelector('.mobile-panel-header button')?.focus({preventScroll: true});
      }
    }));
    if (!open && restoreFocus && focusInside) restoreHudFocus(trigger);
  }
  setHudTabState();
  positionMissionPanels();
}
function toggleMissionPanel(which) {
  const current = document.querySelector('.panel-tabs .tab.active')?.dataset.panel;
  const open = isMobileGameLayout() ? document.getElementById('side-panel')?.classList.contains('open') : desktopConsoleOpen;
  const sabotageOpen = !document.getElementById('sabotage-panel')?.classList.contains('hidden');
  if (open && current === which && !sabotageOpen) closeGamePanel();
  else switchPanel(which);
}

function toggleMissionConsole() {
  const selected = document.querySelector('.panel-tabs .tab.active')?.dataset.panel || 'tasks';
  toggleMissionPanel(selected);
}

function closeCommandMenu(restoreFocus = true) {
  const menu = document.getElementById('mission-actions');
  if (!menu?.open) return false;
  const focused = menu.contains(document.activeElement);
  menu.open = false;
  menu.querySelector('.mission-command-menu').inert = true;
  if (restoreFocus && focused) restoreHudFocus(document.getElementById('btn-actions'));
  return true;
}

function toggleCommandMenu() {
  const menu = document.getElementById('mission-actions');
  if (!menu) return;
  if (menu.open) closeCommandMenu();
  else { menu.open = true; menu.querySelector('.mission-command-menu').inert = false; menu.querySelector('button:not(:disabled)')?.focus(); }
}

function closeGamePanel(restoreTabs = true) {
  const mobile = isMobileGameLayout();
  if (!mobile) { setDesktopConsoleOpen(false, restoreTabs); return; }
  const panel = document.getElementById('side-panel');
  panel?.classList.remove('open');
  if (panel) panel.inert = mobile;
  if (panel) panel.setAttribute('aria-hidden', String(mobile));
  document.getElementById('mobile-panel-backdrop')?.classList.add('hidden');
  if (restoreTabs) {
    const selected = document.querySelector('.panel-tabs .tab.active')?.dataset.panel || 'tasks';
    setHudTabState(selected, false);
    if (mobile) restoreHudFocus(document.querySelector('.hud-tab[data-panel="console"]'));
  }
}

function switchPanel(which) {
  if (which !== 'tasks' && which !== 'players') return;
  if (isMobileGameLayout()) setChatOpen(false, false);
  closeSabotagePanel(false);
  document.querySelectorAll('.panel-tabs .tab').forEach(t => {
    const active = t.dataset.panel === which;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.getElementById('panel-tasks')?.classList.toggle('hidden', which!=='tasks');
  document.getElementById('panel-players')?.classList.toggle('hidden', which!=='players');
  if (which==='players') updatePlayersPanel();
  const mobile = isMobileGameLayout();
  const taskSummary = document.getElementById('task-summary');
  if (taskSummary) taskSummary.hidden = which !== 'tasks' || G.role === 'parasite' || !G.isAlive;
  const panel = document.getElementById('side-panel');
  const wasOpen = mobile && panel?.classList.contains('open');
  panel?.classList.toggle('open', mobile);
  if (panel) panel.inert = false;
  if (panel) panel.setAttribute('aria-hidden', 'false');
  document.getElementById('mobile-panel-backdrop')?.classList.toggle('hidden', !mobile);
  if (!mobile) setDesktopConsoleOpen(true);
  setHudTabState(which, mobile);
  if (mobile && !wasOpen) panel?.querySelector('.mobile-panel-header button')?.focus();
}

window.closeGamePanel = closeGamePanel;

socket.on('meeting_started', (data) => {
  finishMeetingRequest();
  resetCrewActivity();
  G.activeStationTasks = {};
  G.taskAssist = null;
  setMovementRoute(null);
  clearAllSabotageFx();
  sfx('meetingCalled'); G.hasVoted=false; G.votePending=false; G.votedFor=null; G.phase='meeting';
  const title=document.getElementById('meeting-title');
  const sub=document.getElementById('meeting-sub');
  const fileNo=document.getElementById('meeting-file-no');
  const alert=document.getElementById('meeting-alert');
  if (title) title.innerHTML = data.reason==='body_reported' ? `BODY FOUND` : `EMERGENCY HEARING`;
  if (sub)   sub.textContent  =data.reason==='body_reported'?`${data.callerName} reported a body`:`Called by ${data.callerName}`;
  if (alert) {
    const copy = G.activeSabotage?.type === 'reactor' ? 'REACTOR MELTDOWN – PAUSED DURING HEARING' : data.reason === 'body_reported' ? 'BODY REPORTED – REVIEW MOVEMENT RECORDS.' : '';
    alert.textContent = copy;
    alert.classList.toggle('hidden', !copy);
  }
  if (fileNo) fileNo.textContent = 'MEETING ' + String((G.meetingCount = (G.meetingCount||0)+1)).padStart(2,'0');
  updateMeetingHud(data.callerName);
  const msgs=document.getElementById('meeting-messages');
  if (msgs) msgs.innerHTML='';
  renderMeetingPreview();
  showScreen('screen-meeting');
  updateChatConnectionState();
  window.Incident?.meeting(data);
  startCountdown('meeting-timer', remainingFromServer(data, data.duration||30000));
});

function updateMeetingHud(callerName = 'Crew') {
  const room = document.getElementById('meeting-hud-room-code');
  const number = document.getElementById('meeting-hud-number');
  const location = document.getElementById('meeting-hud-location');
  const alive = document.getElementById('meeting-hud-alive');
  const context = document.getElementById('meeting-context-id');
  const caller = document.getElementById('meeting-context-caller');
  const count = String(G.meetingCount || 1).padStart(2, '0');
  if (room) room.textContent = G.roomId || '······';
  if (number) number.textContent = 'MEETING ' + count;
  if (location) location.textContent = G.currentRoom || 'Lab';
  if (alive) alive.textContent = String(G.players.filter(player => player.isAlive !== false).length);
  if (context) context.innerHTML = `<span aria-hidden="true">#</span> MEETING ${count}`;
  if (caller) caller.textContent = callerName || 'Crew';
}

function renderMeetingPreview() {
  const preview = document.getElementById('vote-preview');
  if (!preview) return;
  const animateCrew = window.GameMotion?.capture(preview, '.meeting-player');
  const alive = G.players.filter(player => player.isAlive !== false);
  document.getElementById('meeting-eligible').textContent = 'ACTIVE CREW (' + alive.length + ')';
  document.getElementById('meeting-hud-alive').textContent = String(alive.length);
  preview.innerHTML = G.players.map(player => {
    const isHost = player.id === G.hostId;
    return `
    <div class="meeting-player" data-lost="${player.isAlive===false}" data-motion-key="${esc(player.id)}">
      <span class="meeting-player-avatar">${flightSuit(playerColorById(player.id), player.id)}</span>
      <span class="player-dot" style="background:${playerColorById(player.id)}"></span>
      <span class="meeting-player-name">${esc(player.name)}</span>
      <span class="meeting-player-status${isHost && player.isAlive!==false && !player.disconnected ? ' is-host' : ''}">${player.disconnected?'OFFLINE':player.isAlive===false?'LOST':isHost ? 'HOST' : 'ELIGIBLE'}</span>
    </div>`;
  }).join('');
  animateCrew?.();
}

socket.on('voting_started', (data) => {
  G.ballotId=data.ballotId;
  G.phase='voting'; G.hasVoted=false; G.votePending=false; G.votedFor=null;
  G.votingPlayers=data.players||[]; sfx('votingStarted');
  const voteFileNo=document.getElementById('vote-file-no');
  if (voteFileNo) voteFileNo.textContent = 'MEETING ' + String(G.meetingCount||1).padStart(2,'0');
  showScreen('screen-voting');
  renderVoteGrid(G.votingPlayers);
  updateVoteProgress(0, G.votingPlayers.length);
  updateVoteSelectionStatus(G.isAlive ? 'No vote submitted.' : 'Spectating: ghosts cannot vote.');
  startCountdown('voting-timer', remainingFromServer(data, data.duration||20000));
  saveGameState();
});

socket.on('voting_players_updated', (data) => {
  G.votingPlayers=data?.players||[];
  renderVoteGrid(G.votingPlayers);
  window.Expedition?.syncVoteTarget?.(G.votingPlayers);
  if (Number.isFinite(data?.votedCount) || Number.isFinite(data?.totalAlive)) {
    updateVoteProgress(data.votedCount, data.totalAlive ?? G.votingPlayers.length);
  }
});

socket.on('vote_invalidated', () => {
  if (G.phase !== 'voting' || !G.isAlive) return;
  G.hasVoted=false; G.votePending=false; G.votedFor=null;
  renderVoteGrid(G.votingPlayers);
  updateVoteSelectionStatus('That player left. Choose again or skip.');
});

function renderVoteGrid(list) {
  const grid=document.getElementById('vote-grid');
  if (!grid) return;
  grid.innerHTML=list.map((p,i)=>{
    const isMe=p.id===G.playerId;
    const selected=G.votedFor===p.id;
    const disabled=isMe||!G.isAlive||G.hasVoted||G.votePending;
    return `<button type="button" class="vote-card${selected?' voted':''}" data-id="${p.id}" onclick="castVote('${p.id}')" ${disabled?'disabled':''} aria-pressed="${selected}" aria-label="Vote for ${esc(p.name)}${isMe?' (you, unavailable)':''}">
      <div class="vote-avatar">${flightSuit(playerColorById(p.id), p.id)}</div>
      <div class="vote-name">${esc(p.name)}${isMe?' <small>(you)</small>':''}</div>
      <div class="vote-check" aria-hidden="true">${selected?(window.Incident?.stamp()||icon('check',16)):''}</div>
    </button>`;
  }).join('');
  const skip=document.getElementById('btn-skip-vote');
  if (skip) {
    skip.innerHTML = (window.Incident ? Incident.stamp(true) + ' ' : '') + '<span>Skip Vote</span>';
    const selected=G.votedFor==='skip';
    skip.disabled=!G.isAlive||G.hasVoted||G.votePending;
    skip.classList.toggle('voted',selected);
    skip.setAttribute('aria-pressed',String(selected));
  }
}

function castVote(id, confirmed=false) {
  if (G.phase!=='voting'||!socket.connected||G.hasVoted||G.votePending||!G.isAlive) return;
  if (id!=='skip'&&!G.votingPlayers.some(player=>player.id===id&&player.id!==G.playerId)) return;
  if(!confirmed&&window.Expedition)return Expedition.confirmVote(id,()=>castVote(id,true));
  G.votePending=true; G.votedFor=id; sfx('voteCast');
  renderVoteGrid(G.votingPlayers);
  updateVoteSelectionStatus('Submitting vote...');
  socket.emit('submit_vote', { roomId: G.roomId, playerId: G.playerId, votedPlayerId: id, ballotId:G.ballotId });
}

function updateVoteSelectionStatus(message) {
  const status=document.getElementById('vote-selection-status');
  if (status) status.textContent=message;
  loading.inline(status, G.votePending);
}

function updateVoteProgress(votedCount, totalAlive) {
  const progress=document.getElementById('voting-progress');
  const count = Math.max(0, Number(votedCount) || 0);
  const total = Math.max(0, Number(totalAlive) || 0);
  if (progress) progress.textContent=`${count} / ${total} voted`;
  const fill = document.getElementById('voting-progress-fill');
  if (fill) fill.style.width = `${total ? Math.min(100, count / total * 100) : 0}%`;
}

socket.on('vote_confirmed', () => {
  if(G.phase!=='voting'||!G.votePending)return;
  G.votePending=false; G.hasVoted=true;
  renderVoteGrid(G.votingPlayers);
  const target=G.votedFor==='skip'?'Skip':G.votingPlayers.find(player=>player.id===G.votedFor)?.name||'Recorded';
  updateVoteSelectionStatus(`Vote locked: ${target}`);
  toast('Vote locked','success');
});
socket.on('vote_update', (data) => {
  if (G.phase==='voting' && data) updateVoteProgress(data.votedCount, data.totalAlive);
});

function renderVotingResults(data) {
  clearPhaseTimers(); G.phase='results';
  showScreen('screen-results');
  saveGameState();

  const resultsIcon=document.getElementById('results-icon');
  const title=document.getElementById('results-title');
  const sub=document.getElementById('results-sub');
  const bd=document.getElementById('vote-breakdown');
  const stamp=document.getElementById('results-stamp');
  const ejectedSummary=document.getElementById('ejected-summary');
  const ejectedAvatar=document.getElementById('ejected-avatar');
  const ejectedName=document.getElementById('ejected-player-name');
  const ejectedVerdict=document.getElementById('ejected-verdict');
  const ejectedOutcome=document.getElementById('ejected-outcome');
  document.getElementById('results-inner')?.classList.remove('show-votes');
  const detailsToggle = document.getElementById('btn-view-results');
  const hasVoteDetails = data.votes != null;
  if (detailsToggle) {
    detailsToggle.hidden = !hasVoteDetails;
    detailsToggle.setAttribute('aria-expanded', 'false');
    detailsToggle.querySelector('span').textContent = 'View Results';
  }
  if (bd) { bd.inert = hasVoteDetails; bd.setAttribute('aria-hidden', String(hasVoteDetails)); }

  window.Orbit?.verdict(data);
  title.style.color='';
  ejectedSummary?.classList.add('hidden');
  ejectedOutcome?.classList.add('hidden');
  if(data.noVotes){stamp?.classList.remove('hidden');resultsIcon.innerHTML=window.Incident?.stamp(true)||'';title.textContent='NO VOTES';sub.textContent='No ballots were received. Nobody was ejected.';if(stamp)stamp.textContent='NO RESULT';}
  else if (data.tie)          { resultsIcon.innerHTML = icon('tie',40); title.textContent='TIE - No Ejection'; sub.textContent='The highest vote was tied.'; if (stamp) { stamp.textContent='NO RESULT'; stamp.classList.remove('hidden'); } }
  else if (!data.ejected){ resultsIcon.innerHTML = icon('skip',40); title.textContent='VOTE SKIPPED';        sub.textContent='The crew chose not to eject anyone.'; if (stamp) { stamp.textContent='NO RESULT'; stamp.classList.remove('hidden'); } }
  else {
    const wasP=data.wasParasite;
    ejectedSummary?.classList.toggle('in-neutral',wasP==null);
    resultsIcon.innerHTML = wasP ? icon('check',40) : icon('cross',40);
    title.textContent=(data.ejectedName||'Crew member').toUpperCase()+' - EJECTED';
    title.style.color=wasP?'var(--green)':'var(--red)';
    sub.textContent='The crew voted to eject a player.';
    if (ejectedSummary) {
      ejectedSummary.classList.toggle('is-parasite', !!wasP);
      ejectedSummary.classList.remove('hidden');
    }
    if (ejectedAvatar) {
      ejectedAvatar.innerHTML=flightSuit(playerColorById(data.ejected), data.ejected);
      ejectedAvatar.style.background='var(--surface-sunken)';
    }
    if (ejectedName) ejectedName.textContent=data.ejectedName||'Unknown crew member';
    if (ejectedVerdict && wasP!=null) ejectedVerdict.innerHTML=`${icon(wasP?"parasite":"human",28)}<span>${wasP?'WAS THE PARASITE':'NOT THE PARASITE'}</span>`;
    if (ejectedOutcome && wasP!=null) {
      ejectedOutcome.innerHTML=`${icon(wasP?'check':'cross',36)}<span>${wasP?'A parasite was removed.':'A crew member was removed.'}</span>`;
      ejectedOutcome.classList.remove('hidden');
    }
    if(wasP==null){
      resultsIcon.innerHTML=window.Incident?.stamp()||'';
      title.style.color='var(--text)';
      if(ejectedVerdict)ejectedVerdict.textContent='TEAM SEALED';
      if(ejectedOutcome){ejectedOutcome.textContent='Team disclosure is disabled.';ejectedOutcome.classList.remove('hidden');}
    }
    if (stamp) { stamp.textContent='VOTE RESULT'; stamp.classList.remove('hidden'); }
    sfx('bodyReport');
  }

  if (bd && data.votes && Object.keys(data.votes).length>0) {
    const entries=Object.entries(data.votes).sort((a,b)=>b[1]-a[1]);
    const maxVotes=Math.max(...entries.map(([,count])=>count),1);
    bd.innerHTML=entries.map(([pid,count])=>{
      const p=G.players.find(x=>x.id===pid);
      const nm=p?p.name:(pid==='skip'?'Skip':'Unknown');
      return `<div class="breakdown-row" role="listitem">
        <div class="breakdown-label"><span class="breakdown-name">${esc(nm)}</span><span class="breakdown-count">${window.Incident?Incident.stamp(pid==='skip').repeat(Math.min(15,count)):''}${count}</span></div>
        <div class="breakdown-track" aria-hidden="true"><div class="breakdown-fill" style="width:${Math.round((count/maxVotes)*100)}%"></div></div>
      </div>`;
    }).join('');
  } else if (bd) bd.innerHTML = data.noVotes || data.votes
    ? '<p class="anonymous-result">No votes were cast.</p>'
    : '<p class="anonymous-result">Anonymous voting enabled</p>';

  startResultsCountdown(remainingFromServer(data, data.duration ?? 6000));
}
socket.on('voting_results', renderVotingResults);

function startResultsCountdown(duration) {
  if (G.resultsTimer) clearInterval(G.resultsTimer);
  const total=Math.max(0,Number(duration)||0);
  const deadlinePerf=performance.now()+total;
  const text=document.getElementById('results-return-text');
  const fill=document.getElementById('results-return-fill');
  const tick=()=>{
    const remaining=Math.max(0,deadlinePerf-performance.now());
    if (text) text.textContent = remaining ? `Next phase in ${Math.ceil(remaining/1000)}s` : 'Waiting for the next phase…';
    if (fill) fill.style.width = `${total ? (remaining/total)*100 : 0}%`;
    if (remaining<=0) {
      clearInterval(G.resultsTimer); G.resultsTimer=null;
    }
  };
  G.resultsTimer=setInterval(tick,200);
  tick();
}

function toggleResultDetails() {
  const panel=document.getElementById('results-inner');
  const button=document.getElementById('btn-view-results');
  if (!panel || !button || button.hidden) return;
  const isOpen=panel.classList.toggle('show-votes');
  button.setAttribute('aria-expanded', String(isOpen));
  button.querySelector('span').textContent = isOpen ? 'Hide Results' : 'View Results';
  const details = document.getElementById('vote-breakdown');
  if (details) { details.inert = !isOpen; details.setAttribute('aria-hidden', String(!isOpen)); }
}

let gameOverTimers = [];
function clearGameOverTimers() {
  gameOverTimers.forEach(clearTimeout);
  gameOverTimers = [];
}

function renderGameOver(data) {
  clearGameOverTimers();
  finishMeetingRequest();
  finishGameExit();
  finishRoundStart();
  closeGameExitDialog(true, false);
  setMovementRoute(null);
  G.phase='game_over'; G.contamination={}; G.spoofUsed=false; G.stationEvent=null; stopEventCountdown(); updateBioBanner(); updateEventBanner(); clearPhaseTimers(); clearAllSabotageFx(); clearSession();
  Object.values(G.bodyDecayTimers).forEach(clearTimeout); G.bodyDecayTimers = {};
  showScreen('screen-gameover');
  document.getElementById('screen-gameover').scrollTop = 0;
  const gameoverIcon=document.getElementById('gameover-icon');
  const title=document.getElementById('gameover-title');
  const reason=document.getElementById('gameover-reason');
  const outcome=document.getElementById('gameover-outcome');
  const grid=document.getElementById('gameover-results');
  const myRole = data.players?.find(player => player.id === G.playerId)?.role || G.role;
  const iAmParasite = myRole==='parasite';
  const humansWon   = data.winner==='humans';
  const endingKind = window.Incident?.endingMode?.(data.winner, data.reason)
    || (humansWon
      ? (data.reason === 'All tasks done' ? 'power' : data.reason === 'All parasites eliminated' ? 'clear' : 'rescue')
      : (data.reason === 'Reactor exploded!' ? 'fire' : 'breach'));
  document.getElementById('screen-gameover').dataset.ending = endingKind;
  const iWon        = (iAmParasite && !humansWon) || (!iAmParasite && humansWon);
  if (outcome) { outcome.textContent=iWon?'Victory':'Defeat'; outcome.className=`gameover-outcome ${iWon?'victory':'defeat'}`; }
  if (humansWon){ gameoverIcon.innerHTML = icon('star',40); title.textContent='HUMANS WIN!'; title.style.color='var(--green)'; }
  else          { gameoverIcon.innerHTML = icon('skull',40); title.textContent='PARASITES WIN!'; title.style.color='var(--red)'; }
  sfx(iWon ? 'victory' : 'defeat');
  if (reason) reason.textContent=data.reason||'';
  renderTruthTimeline(data.timeline, data.players);

  if (grid) {
    grid.innerHTML=(data.players||[]).map((p,i)=>`
      <div role="listitem" class="result-card ${p.role==='parasite'?'parasite':'human'} ${!p.alive?'eliminated':''}">
        <div class="final-suit">${flightSuit(playerColor(p.crewSeat ?? i), p.id, p)}</div>
        <strong class="manifest-name">${esc(p.name)}</strong>
        <div class="result-role-badge ${p.role==='parasite'?'parasite':'human'} role-hidden-badge" id="reveal-badge-${i}">${window.RoleBriefing?.insignia(p.role,p.variant)||''}${(p.role||'human').toUpperCase()}</div>
      </div>`).join('');
    window.Incident?.ending(data);
    (data.players||[]).forEach((p,i)=>{
      gameOverTimers.push(setTimeout(()=>{
        if (G.phase !== 'game_over') return;
        const b=document.getElementById('reveal-badge-'+i);
        if (b) { b.classList.remove('role-hidden-badge'); b.classList.add('role-revealed-badge'); }
        if (p.role==='parasite') sfx('roleParasite');
      }, prefersReducedMotion() ? 0 : 160 + Math.min(i * 50, 350)));
    });
  }
}
socket.on('game_over', renderGameOver);

const rematchButton = document.getElementById('btn-rematch');
const rematchStatus = document.getElementById('rematch-status');
rematchButton?.addEventListener('click', () => {
  if (!socket.connected || G.phase !== 'game_over') return;
  socket.emit('rematch_vote', {roomId:G.roomId, playerId:G.playerId,
    accept:rematchButton.getAttribute('aria-pressed') !== 'true'});
});
socket.on('rematch_status', data => {
  if (!rematchButton || data?.roomId !== G.roomId || G.phase !== 'game_over') return;
  rematchButton.setAttribute('aria-pressed', String(data.accepted));
  rematchButton.textContent = data.accepted ? 'Withdraw from rematch' : 'Play again with crew';
  rematchStatus.textContent = data.count + ' of ' + data.online + ' agree. All connected players must agree (minimum 4).';
});
socket.on('rematch_expired', () => {
  if (!rematchButton || G.phase !== 'game_over') return;
  rematchButton.disabled = true;
  rematchStatus.textContent = 'This room has closed. Return to Entry to create a new room.';
});
socket.on('rematch_started', data => {
  if (data?.roomId !== G.roomId || G.phase !== 'game_over' || !data.playerId) return;
  resetClientSession();
  clearSession();
  Object.assign(G, {roomId:data.roomId, playerId:data.playerId, playerName:data.playerName,
    hostId:data.hostId, isHost:data.hostId === data.playerId});
  saveSession();
  saveGameState();
  // Recreate the document to discard all private round UI, timers and event handlers.
  if (sameSession(G, readSavedSession(SESS_KEY))) location.reload();
  else socket.emit('attempt_reconnect', {roomId:G.roomId, playerId:G.playerId});
});

function returnToLobby() {
  clearGameOverTimers();
  clearSession(); location.reload();
}

let _actionPickerReturnFocus = null;

function getFocusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.checkVisibility({checkVisibilityCSS: true})
      && !el.closest('[inert], [hidden], [aria-hidden="true"]'));
}

function trapFocus(container, event) {
  if (event.key !== 'Tab') return false;
  const focusable = getFocusableElements(container);
  if (!focusable.length) {
    event.preventDefault();
    container.tabIndex = -1;
    container.focus({preventScroll: true});
    return true;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const current = document.activeElement;
  if (!focusable.includes(current) || current === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus({preventScroll: true});
  }
  return true;
}

function closeActionPicker(restoreFocus = true) {
  const picker = document.querySelector('.action-picker-overlay:not(.is-closing)');
  if (!picker) return false;
  picker.inert = true;
  picker.classList.add('is-closing');
  picker.setAttribute('aria-hidden', 'true');
  picker.removeAttribute('aria-modal');
  picker.removeAttribute('aria-labelledby');
  picker.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  if (prefersReducedMotion()) picker.remove();
  else {
    const exit = picker.animate([{opacity: 1}, {opacity: 0}], {duration: 140, easing: 'ease-out', fill: 'forwards'});
    exit.finished.then(() => picker.remove(), () => picker.remove());
  }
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
  setMembraneOrigin(dialog, _actionPickerReturnFocus);
  requestAnimationFrame(() => optionList.querySelector('button')?.focus() || closeButton.focus());
}

function useCamera() {
  if(window.RoomExplorer&&!RoomExplorer.canAt('camera',RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom,G.map.id),'camera'))){RoomExplorer.goToAction('camera',null,useCamera);return;}
  if (G.role !== 'human' || !G.isAlive || G.currentRoom !== 'Security' || G.cameraCooldown > 0) return;
  openActionPicker({
    title: 'Security cameras', description: 'Select a room to monitor',
    options: ALL_ROOMS.map(room => ({ id: room, label: room, iconHtml: ROOM_ICONS[room], meta: room === G.currentRoom ? 'Current' : '' })),
    onSelect: option => doCamera(option.id),
  });
}

window.doCamera = function(room) {
  sfx('click');
  if (submitCrewAction('use_camera', { roomId: G.roomId, playerId: G.playerId, targetRoom: room })) crewInteractGesture();
};

function cleanBody(bodyId) {
  if (G.role !== 'parasite' || G.variant !== 'janitor' || !G.isAlive) return;
  const bodies = bodyId?(window.RoomExplorer?.nearbyBodies('clean')||[]).filter(b=>b.bodyId===bodyId):[window.RoomExplorer?.bodyTargetFor('clean')].filter(Boolean);
  if (!bodies.length) { toast('Move closer to the body', 'warning'); return; }
  sfx('click');
  submitCrewAction('clean_body', { roomId: G.roomId, playerId: G.playerId, bodyId: bodies[0].bodyId });
}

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

function inspectRoom() {
  if (G.role !== 'human' || G.variant !== 'detective' || !G.isAlive || G.detectiveUsed) return;
  if(window.RoomExplorer&&!RoomExplorer.canAt('inspect',RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom,G.map.id),'inspect'))){RoomExplorer.goToAction('inspect',null,inspectRoom);return;}
  doInspect(G.currentRoom);
}

window.doInspect = function(room) {
  sfx('click');
  submitCrewAction('inspect_room', { roomId: G.roomId, playerId: G.playerId, targetRoom: room });
};

function protectPlayer() {
  if (G.role !== 'human' || G.variant !== 'medic' || !G.isAlive || G.medicUsed) return;
  const target=window.RoomExplorer?.targetFor('protect');
  if(!target){window.RoomExplorer?.open();toast('Move beside a player to protect them.','warning');return;}
  doProtect(target.id);
}

window.doProtect = function(targetId) {
  if(!window.RoomExplorer?.nearby('protect').some(p=>p.id===targetId))return;
  sfx('click');
  submitCrewAction('medic_protect', { roomId: G.roomId, playerId: G.playerId, targetPlayerId: targetId });
};

const ROOM_ICONS={ Lab:icon('lab',20), Reactor:icon('reactor',20), Security:icon('security',20), Storage:icon('storage',20), MedBay:icon('medbay',20), Communications:icon('comms',20) };
const {rooms: ALL_ROOMS, layouts: MAP_LAYOUTS, shells: MAP_SHELLS, ringLink, membraneCurve, travelPath: stationTravelPath} = window.StationMapGeometry;
const SECTOR_FLAVOR={ Lab:'humming consoles', Reactor:'core heat rising', Security:'eyes everywhere', Storage:'crates & shadows', MedBay:'sterile, cold', Communications:'static on all bands' };
const COMPACT_MAP_LAYOUTS = {
  station_core: {
    ...MAP_LAYOUTS.station_core,
    Lab: { x: 18, y: 26 },
    Reactor: { x: 50, y: 86 },
    Security: { x: 50, y: 14 },
    Storage: { x: 82, y: 66 },
    MedBay: { x: 18, y: 72 },
    Communications: { x: 82, y: 26 },
    hub: { x: 50, y: 49 },
  },
  outpost_ring: {
    ...MAP_LAYOUTS.outpost_ring,
    Lab: { x: 82, y: 24 },
    Reactor: { x: 50, y: 14 },
    Security: { x: 18, y: 32 },
    Storage: { x: 18, y: 72 },
    MedBay: { x: 50, y: 86 },
    Communications: { x: 82, y: 68 },
  },
};
const compactMapQuery = window.matchMedia('(max-width: 560px)');
const refreshMapAtBreakpoint = () => {
  if (document.getElementById('screen-game')?.classList.contains('active')) renderStationMap();
};
if (compactMapQuery.addEventListener) compactMapQuery.addEventListener('change', refreshMapAtBreakpoint);
else compactMapQuery.addListener(refreshMapAtBreakpoint);
window.matchMedia('(min-width:769px)').addEventListener('change',refreshMapAtBreakpoint);
function membraneTube(from, to, {active = false, reachable = false, sealed = false} = {}) {
  const path = `M ${from.x} ${from.y} ${membraneCurve(from, to)}`;
  const state = sealed ? ' is-sealed' : active ? ' active' : reachable ? ' reachable' : '';
  return `<path class="map-tube-foot" d="${path}"/><path class="map-tube-joints" d="${path}" pathLength="100"/><path class="map-tube-shell" d="${path}"/><path class="map-corridor${state}" d="${path}"/><path class="map-corridor-seam" d="${path}"/>`;
}


function previewStationDestination(map,layout,button) {
  const target=button?.dataset.room,valid=button&&!button.disabled&&!G.isMoving;
  const path=map.querySelector('.map-route-preview');
  if (map.querySelector('.route-target') === (valid ? button : null) && (valid || !path?.getAttribute('d'))) return;
  map.querySelectorAll('.route-target').forEach(n=>n.classList.remove('route-target'));
  map.querySelectorAll('.room-cell .rc-state').forEach(n => { n.textContent = n.dataset.idle || ''; });
  if (path) {
    const route = valid && target !== G.currentRoom ? stationTravelPath(layout,G.currentRoom,target) : '';
    path.setAttribute('d', route);
    if (route) window.GameMotion?.play(path, [{opacity:.55},{opacity:1}], {duration:140}, 'route');
  }
  if(valid){button.classList.add('route-target');const state=button.querySelector('.rc-state');if(state)state.textContent=target===G.currentRoom?'Enter':(RoomPaths.passage(G.map.id,G.currentRoom,target,G.activeSabotage?.type).duration/1000)+'s';}
}

const ROOM_FLOORPLANS = {
  Lab: '<rect x="14" y="13" width="24" height="9" rx="2"/><rect x="14" y="35" width="24" height="9" rx="2"/><path d="M48 15h24v30H48M48 30h24"/><circle cx="57" cy="23" r="3"/><circle cx="64" cy="37" r="3"/>',
  Reactor: '<circle cx="44" cy="30" r="17"/><circle cx="44" cy="30" r="10"/><circle cx="44" cy="30" r="3"/><path d="M44 8v5m0 34v5M22 30h5m34 0h8M28 14l5 5m22 22 5 5M28 46l5-5m22-22 5-5"/>',
  Security: '<rect x="14" y="14" width="18" height="12" rx="2"/><rect x="37" y="14" width="18" height="12" rx="2"/><rect x="60" y="14" width="14" height="12" rx="2"/><path d="M15 32h59v11H15zM25 37h11m7 0h7m7 0h9"/>',
  Storage: '<rect x="14" y="13" width="20" height="15" rx="2"/><rect x="14" y="32" width="20" height="15" rx="2"/><rect x="40" y="13" width="20" height="15" rx="2"/><rect x="40" y="32" width="20" height="15" rx="2"/><path d="M68 15v30M73 15v30M18 20h12m14 0h12M18 39h12m14 0h12"/>',
  MedBay: '<rect x="14" y="14" width="26" height="32" rx="4"/><rect x="51" y="14" width="26" height="32" rx="4"/><path d="M14 24h26M51 24h26M25 30v10m-5-5h10M62 30v10m-5-5h10"/>',
  Communications: '<path d="M15 42h58M23 42V30h19v12M55 42V22h12v20M24 18a18 18 0 0 1 29 0M30 23a10 10 0 0 1 17 0"/><circle cx="39" cy="29" r="2"/><path d="M61 13v9m-5-9h10"/>',
};
function roomFloorplan(room) {
  return `<svg class="rc-plan" viewBox="0 0 96 60" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true" focusable="false"><path class="rc-plan-shell" d="M10 6h64l12 12v28l-8 8H10l-6-6V12Z"/>${ROOM_FLOORPLANS[room] || ''}</svg>`;
}

function overviewBulkhead(ring) {
  const shell = ring
    ? 'M22 2H226Q246 2 246 22V114Q246 134 226 134H22Q2 134 2 114V22Q2 2 22 2Z'
    : 'M17 2H231L246 17V119L231 134H17L2 119V17Z';
  const seam = ring
    ? 'M22 7H226Q241 7 241 22V114Q241 129 226 129H22Q7 129 7 114V22Q7 7 22 7Z'
    : 'M19 7H229L241 19V117L229 129H19L7 117V19Z';
  return `<svg class="rc-bulkhead" viewBox="0 0 248 136" preserveAspectRatio="none" aria-hidden="true"><path class="rc-casing" d="${shell}"/><path class="rc-casing-rim" d="${seam}"/><path class="rc-casing-divider" d="M15 34H233M15 103H233"/></svg>`;
}

function animateLocalMovement(map, route) {
  if (movementFrame !== null) cancelAnimationFrame(movementFrame);
  movementFrame = null;
  const path = map.querySelector('.movement-trail');
  const bead = map.querySelector('.movement-bead');
  const flow = map.querySelector('.movement-flow');
  if (!path || !bead || !flow || !route || prefersReducedMotion()) return;
  const length = path.getTotalLength();
  const svg = path.ownerSVGElement.getBoundingClientRect();
  const sourceCell=map.querySelector(`[data-room="${route.from}"]`),destinationCell=map.querySelector(`[data-room="${route.to}"]`);
  const source = (sourceCell?.querySelector('.rc-preview')||sourceCell)?.getBoundingClientRect();
  const destination = (destinationCell?.querySelector('.rc-preview')||destinationCell)?.getBoundingClientRect();
  const inside = (point, box) => box && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
  let start = 0, end = null, screenLength = 0, previousPixel = null;
  const samples = [];
  for (let i = 0; i <= 240; i++) {
    const distance = length * i / 240, point = path.getPointAtLength(distance);
    const pixel = {x: svg.left + point.x * svg.width / 100, y: svg.top + point.y * svg.height / 100};
    if (previousPixel) screenLength += Math.hypot(pixel.x - previousPixel.x, pixel.y - previousPixel.y);
    samples.push({distance, screenLength}); previousPixel = pixel;
    if (inside(pixel, source)) start = distance;
    if (end === null && distance > start && inside(pixel, destination)) end = distance;
  }
  end ??= length;
  const screenDistance = distance => {
    const index = Math.min(239, Math.floor(distance / length * 240));
    const a = samples[index], b = samples[index + 1];
    return a.screenLength + (b.screenLength - a.screenLength) * (distance - a.distance) / (b.distance - a.distance || 1);
  };
  const startPixel = screenDistance(start), endPixel = screenDistance(end);
  const packetLength = Math.min(54, (endPixel - startPixel) * .28);
  flow.setAttribute('stroke-dasharray', `${packetLength} ${screenLength + packetLength}`);
  const update = () => {
    if (!G.isMoving || G.movementRoute !== route || !bead.isConnected || prefersReducedMotion()) { movementFrame = null; return; }
    const fraction = Math.min(1, Math.max(0, (Date.now() - route.startedAt) / (route.duration || 2000)));
    const pixelDistance = startPixel + (endPixel - startPixel + packetLength) * fraction;
    const index = Math.max(1, samples.findIndex(sample => sample.screenLength >= pixelDistance));
    const a = samples[index - 1], b = samples[index];
    const distance = pixelDistance >= screenLength ? length
      : a.distance + (b.distance - a.distance) * (pixelDistance - a.screenLength) / (b.screenLength - a.screenLength || 1);
    const point = path.getPointAtLength(distance);
    flow.setAttribute('stroke-dashoffset', packetLength - pixelDistance);
    bead.setAttribute('cx', point.x);
    bead.setAttribute('cy', point.y);
    movementFrame = fraction < 1 ? requestAnimationFrame(update) : null;
  };
  update();
}

function renderStationMap() {
  const map=document.getElementById('station-map');
  if (!map) return;
  const focusedRoom=map.contains(document.activeElement)?document.activeElement.closest('.room-cell')?.dataset.room:null;
  const hoveredRoom=map.querySelector('.room-cell:hover')?.dataset.room;
  const title=document.getElementById('station-map-title');
  if (title) title.textContent = G.map?.name || 'Station Map';
  const privacyNote = document.querySelector('#map-key .map-privacy-note');
  if (privacyNote) privacyNote.hidden = !G.isAlive;
  map.setAttribute('aria-label', `${G.map?.name || 'Station'} rooms${G.isMoving && G.movementRoute ? `, moving from ${G.movementRoute.from} to ${G.movementRoute.to}` : ''}`);
  map.setAttribute('aria-busy', String(!!G.isMoving));
  const layouts = compactMapQuery.matches ? COMPACT_MAP_LAYOUTS : MAP_LAYOUTS;
  const layout = layouts[G.map?.id] || layouts.station_core;
  const ring = layout.links === 'ring';
  const pos = {};
  ALL_ROOMS.forEach(r => { pos[r] = layout[r] || { x: 50, y: 50 }; });

  const cellState = room => {
    const isCurrent=room===G.currentRoom;
    const bridgeDown = window.StationRules?.isSystemAffected?.(G.activeSabotage?.type, activeStationEventId(), 'outpost_bridge') ?? (G.activeSabotage?.type === 'lights');
    const isLocked=!!G.doors[room]||RoomPaths.passage(G.map?.id,G.currentRoom,room,G.activeSabotage?.type,bridgeDown).blocked;
    const myTask = G.role === 'human' && G.isAlive &&
      G.tasks.some(t => t.room === room && !t.isFake && !G.completedTasks.includes(t.id));
    const bodies=G.visibleBodies.filter(b=>b.room===room);
    const adj=G.map?.adjacency;
    const reachable=isCurrent||(adj&&adj[G.currentRoom]?.includes(room));
    let cls='room-cell';
    if (isCurrent)     cls+=' current';
    if (isLocked)      cls+=' locked';
    if (myTask)        cls+=' has-task';
    if (bodies.length) cls+=' has-body';
    if (reachable && !isCurrent && !isLocked && !G.doors[G.currentRoom] && G.isAlive) cls+=' is-reachable';
    if (!reachable&&!isLocked) cls+=' unreachable';
    return { isCurrent, isLocked, myTask, bodies, reachable, cls };
  };

  const {hull, seam, well, plating, ribs} = MAP_SHELLS[G.map?.id] || MAP_SHELLS.station_core;
  const corridors = [`<defs><linearGradient id="station-hull-material" x2="0" y2="1"><stop stop-color="var(--surface)"/><stop offset="1" stop-color="var(--bg)"/></linearGradient><linearGradient id="chamber-material" x2="0" y2="1"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface-sunken)"/></linearGradient></defs>
    ${window.DeckArt?.hull(ring)||''}
    <path class="station-rim" d="${hull}"/><path class="station-hull" d="${hull}"/><path class="station-seam" d="${seam}"/>
    ${well ? `<path class="station-well" d="${well}"/>` : ''}<path class="station-plating" d="${plating}"/><path class="station-braces" d="${ribs}"/>`];
  const adj=G.map?.adjacency;
  (G.isAlive && G.role === 'parasite' ? G.map?.vents || [] : []).forEach(({a,b})=>{
    const pa=pos[a], pb=pos[b];
    corridors.push(`<path class="map-vent" d="M ${pa.x} ${pa.y} ${membraneCurve(pa, pb, -6)}"/>`);
  });
  if (layout.hub) ALL_ROOMS.forEach(room => {
    const connected = room === G.currentRoom || (adj ? adj[G.currentRoom]?.includes(room) : true);
    corridors.push(membraneTube(pos[room], layout.hub, {
      active: G.isAlive && room === G.currentRoom,
      reachable: G.isAlive && connected,
      sealed: connected && !!(G.doors[room] || G.doors[G.currentRoom]),
    }));
  });
  if (ring) for (let i=0;i<ALL_ROOMS.length;i++){
    for (let j=i+1;j<ALL_ROOMS.length;j++){
      const a=ALL_ROOMS[i], b=ALL_ROOMS[j];
      const linked = adj ? adj[a]?.includes(b) || adj[b]?.includes(a) : true;
      if (!ringLink(a, b) || !linked) continue;
      const reachable = G.isAlive && (a === G.currentRoom || b === G.currentRoom);
      const bridgeDown = window.StationRules?.isSystemAffected?.(G.activeSabotage?.type, activeStationEventId(), 'outpost_bridge') ?? (G.activeSabotage?.type === 'lights');
      corridors.push(membraneTube(pos[a], pos[b], {active: reachable, sealed: !!(G.doors[a] || G.doors[b] || RoomPaths.passage(G.map?.id,a,b,G.activeSabotage?.type,bridgeDown).blocked)}));
    }
  }
  const route = G.movementRoute;
  if (G.isMoving && route && pos[route.from] && pos[route.to] && !prefersReducedMotion()) {
    const path = stationTravelPath(layout,route.from,route.to);
    const beadAspect = map.clientWidth / Math.max(1, map.clientHeight);
    corridors.push(`<path class="movement-trail" d="${path}"/><path class="movement-flow" d="${path}"/><ellipse class="movement-bead" rx=".28" ry="${(.28 * beadAspect).toFixed(3)}"/>`);
  }

  const spatialOverview=window.matchMedia('(min-width:769px)').matches;
  const bulkhead = spatialOverview ? overviewBulkhead(ring) : '';
  const cellHtml = ALL_ROOMS.map(room=>{
    const st = cellState(room);
    const unreachable = !st.reachable && !st.isLocked;
    const sealedExit = !st.isCurrent && !!G.doors[G.currentRoom];
    const occupancyKnown = !G.isAlive || room === G.currentRoom;
    const here = occupancyKnown ? (G.roomPlayers[room] || []).filter(p => p.isAlive !== false) : [];
    const shownCrew = here.slice(0, 4);
    const crewChips = !here.length ? '' : spatialOverview
      ? `<span class="rc-occupancy" title="${esc(here.map(p => p.id === G.playerId ? 'You' : p.name).join(', '))}"><svg class="ui-icon" width="14" height="14" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M3 3h4v4H3ZM1 9h8v5H7v-3H3v3H1ZM10 4h3v3h-3ZM11 9h4v4h-2v-2h-2Z"/></svg>${here.length}</span>`
      : shownCrew.map(p => '<i role="img" aria-label="' + esc(p.name) + '" style="--player-color:' + playerColorById(p.id) + '"' + (p.id === G.playerId ? ' class="you-ring"' : '') + ' title="' + esc(p.name) + '">' + esc(p.name).charAt(0).toUpperCase() + '</i>').join('') +
        (here.length > shownCrew.length ? '<i class="more" aria-label="' + (here.length - shownCrew.length) + ' more crew">+' + (here.length - shownCrew.length) + '</i>' : '');
    const meta = [];
    if (st.myTask) meta.push(`<span class="rc-marker rc-marker-task" title="Unfinished task">${spatialOverview ? icon('tasks', 13) : 'Task'}</span>`);
    const ventHere = G.isAlive && G.role === 'parasite' && (G.map?.vents || []).some(v => v.a === room || v.b === room);
    if (ventHere) meta.push(`<span class="rc-marker rc-marker-vent" title="Vent access">${spatialOverview ? icon('vent', 13) : 'Vent'}</span>`);
    const repairRoom = { lights:'Lab', reactor:'Reactor', doors:'Security', comms:'Communications' }[G.activeSabotage?.type];
    const repairHere = room === repairRoom;
    const arriving = G.arrival?.room === room && Date.now() - G.arrival.startedAt < 650;
    const constricting = repairHere && Date.now() < (G.sabotageMotionUntil || 0);
    if (repairHere) meta.push(`<span class="rc-marker rc-marker-repair" title="Repair location">${spatialOverview ? icon('wrench', 13) : 'Fix'}</span>`);
    if (st.bodies.length) {
      const expiresAt = Number(st.bodies[0].evidenceExpiresAt) || 0;
      const remaining = expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) : null;
      meta.push(`<span class="rc-marker rc-marker-body">Body${remaining !== null ? ` <time data-evidence-expires="${expiresAt}">${remaining}s</time>` : ''}</span>`);
    }
    const ariaParts = [room];
    if (st.isCurrent) ariaParts.push('your current room, activate to enter'+(st.isLocked?', door locked':''));
    else if (unreachable) ariaParts.push('out of reach');
    else if (st.isLocked || sealedExit) ariaParts.push('locked');
    else if (G.isAlive) ariaParts.push('reachable, activate to move');
    else ariaParts.push('observation only');
    ariaParts.push(occupancyKnown ? `${here.length} crew visible` : 'crew not visible');
    if (st.myTask) ariaParts.push('task available');
    if (st.bodies.length) ariaParts.push('body evidence');
    if (ventHere) ariaParts.push('vent access');
    if (repairHere) ariaParts.push('repair location');
    const action=st.isCurrent?'Enter room':unreachable?'Not connected':st.isLocked||sealedExit?'Locked':'Travel';
    const preview=spatialOverview&&window.RoomExplorer?.preview(room,G.map?.id);
    const idle = st.isCurrent ? 'Here' : st.isLocked ? 'Locked' : '';
    return `<button type="button" data-room="${room}" title="${esc(action+' · '+room)}" class="${st.cls}${repairHere ? ' repair-location' : ''}${arriving ? ' is-arriving' : ''}${constricting ? ' is-constricting' : ''}" ${unreachable || (!st.isCurrent&&(st.isLocked||G.doors[G.currentRoom])) || !G.isAlive || G.isMoving ? 'disabled' : ''}
      aria-label="${esc(ariaParts.join(', '))}"${st.isCurrent ? ' aria-current="location"' : ''}
      style="left:${pos[room].x}%;top:${pos[room].y}%;animation-delay:${arriving ? -Math.min(650, Date.now() - G.arrival.startedAt) : 0}ms"
      onclick="${st.isCurrent ? 'window.RoomExplorer?.open()' : `moveToRoom('${room}')`}">
      ${bulkhead}<span class="rc-top"><span class="rc-glyph" aria-hidden="true">${st.isLocked?icon('lock',18):ROOM_ICONS[room]}</span><span class="rc-name">${room==='Communications'?'Comms':room}</span>${spatialOverview?`<span class="rc-state${st.isLocked&&!st.isCurrent?' is-locked':''}" data-idle="${idle}">${idle}</span>`:''}</span>
      <span class="rc-interior">${preview?`<span class="rc-preview">${preview}</span>`:roomFloorplan(room)}${!spatialOverview?`<span class="rc-detail">${st.isCurrent?'<span class="rc-state">Here</span>':st.isLocked?'<span class="rc-state is-locked">Locked</span>':''}${crewChips?`<span class="rc-crew">${crewChips}</span>`:''}</span>`:''}</span>
      ${spatialOverview?`<span class="rc-footer"><span class="rc-meta">${meta.join('')}</span>${crewChips?`<span class="rc-crew">${crewChips}</span>`:''}</span>`:meta.length?`<span class="rc-meta">${meta.join('')}</span>`:''}
    </button>`;
  }).join('');

  map.classList.toggle('map-ring', ring);
  const hub = layout.hub ? `<div class="map-transit-hub" style="left:${layout.hub.x}%;top:${layout.hub.y}%" aria-hidden="true"><svg class="junction-art" viewBox="0 0 100 100"><path class="junction-foot" d="M28 6h44l22 22v44L72 94H28L6 72V28Z"/><path class="junction-frame" d="M30 10h40l20 20v40L70 90H30L10 70V30Z"/><circle class="junction-well" cx="50" cy="50" r="29"/><circle class="junction-track" cx="50" cy="50" r="37"/><path class="junction-mounts" d="M28 19l6 6m32 0l6 -6M19 72l6 -6m41 0l6 6M48 11h4m-4 78h4"/></svg><span>HUB</span></div>` : '';
  const markup = `<svg class="map-corridors" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${corridors.join('')}<path class="map-route-preview"/></svg>` + hub + cellHtml;
  // Interior movement can change while the public schematic stays identical.
  // Preserve focus and the in-flight animation on these repeated snapshots.
  if (map._schematic === markup && map.childElementCount && !G.isMoving) {
    window.dispatchEvent(new Event('station-rendered'));
    return;
  }
  map._schematic = markup;
  map.innerHTML = markup;
  map.onpointerover=event=>previewStationDestination(map,layout,event.target.closest('.room-cell'));
  map.onpointerleave=()=>previewStationDestination(map,layout,null);
  map._intentEvents?.abort();map._intentEvents=new AbortController();
  map.addEventListener('focusin',event=>previewStationDestination(map,layout,event.target.closest('.room-cell')),{signal:map._intentEvents.signal});
  map.addEventListener('focusout',event=>{if(!map.contains(event.relatedTarget))previewStationDestination(map,layout,null);},{signal:map._intentEvents.signal});
  if(focusedRoom)map.querySelector(`[data-room="${focusedRoom}"]`)?.focus({preventScroll:true});
  else if(hoveredRoom)previewStationDestination(map,layout,map.querySelector(`[data-room="${hoveredRoom}"]`));
  animateLocalMovement(map, route);
  window.dispatchEvent(new Event('station-rendered'));
}

function updateHUD() {
  const el=document.getElementById('hud-room-name'); if(el) el.textContent=G.currentRoom;
  const alive=G.players.filter(p=>p.isAlive!==false).length;
  const ac=document.getElementById('alive-counter');
  if (ac) { ac.innerHTML='ALIVE <b>'+alive+'</b>'; ac.classList.toggle('low', alive<=3); }
  const code=document.getElementById('hud-code');
  if (code && G.roomId) code.textContent=G.roomId;
  const taskbar=document.getElementById('taskbar-txt');
  if (taskbar) taskbar.innerHTML='YOUR TASKS <b id="task-count">'+G.taskProgress.completed+'/'+G.taskProgress.total+'</b>';
  const wrap=document.getElementById('task-bar-wrap');
  if (wrap) { wrap.setAttribute('aria-valuenow', String(Math.round(G.taskProgress.percent||0))); wrap.hidden = G.role === 'parasite'; }
  updateTaskLauncher();
}

function updateTaskLauncher() {
  const count = document.getElementById('mission-task-count');
  if (!count) return;
  count.hidden = G.role === 'parasite' || !G.isAlive;
  count.textContent = `${G.taskProgress.completed}/${G.taskProgress.total}`;
  document.querySelector('.hud-tab[data-panel="console"]')?.setAttribute('aria-label', count.hidden
    ? 'Mission: tasks and crew (T / P)' : `Mission: ${G.taskProgress.completed} of ${G.taskProgress.total} tasks complete; crew (T / P)`);
}

function updateRoomTaskAction() {
  let button = document.getElementById('btn-work');
  if (G.role !== 'human' || !G.isAlive) { button?.remove(); return; }
  if (!button) {
    button = document.createElement('button');
    button.id = 'btn-work'; button.type = 'button'; button.className = 'action-btn action-btn-work';
    button.innerHTML = icon('tasks', 20) + '<span>Work</span>';
    button.onclick = () => {
      const task = G.tasks.find(task => task.room === G.currentRoom && !G.completedTasks.includes(task.id));
      if (task && !G.isMoving && !G.pendingTaskId && !G.activeTaskId) openTask(task);
    };
    document.getElementById('action-controls')?.prepend(button);
  }
  const task = G.tasks.find(task => task.room === G.currentRoom && !G.completedTasks.includes(task.id));
  button.disabled = !task || G.isMoving || G.isRepairing || !!G.pendingTaskId || !!G.activeTaskId;
  button.classList.toggle('hidden', !task && !G.pendingTaskId && !G.activeTaskId);
  button.title = G.pendingTaskId ? 'Waiting for the task station' : G.activeTaskId ? 'Finish or close the current task' : task ? task.name : 'No unfinished task in this room';
  button.setAttribute('aria-label', task ? `Work: ${task.name}` : 'Work: no unfinished task in this room');
  loading.inline(button, G.pendingTaskId);
}

function renderActionBar() {
  updateRoomTaskAction();
  const reportBtn=document.getElementById('btn-report');
  const killBtn=document.getElementById('btn-kill');
  const meetBtn=document.getElementById('btn-meeting');
  const fixBtn=document.getElementById('btn-fix');
  if (!reportBtn) return;

  const bodiesHere=G.visibleBodies.filter(b=>b.room===G.currentRoom&&!b.reported);
  const nearBodies=window.RoomExplorer?.nearbyBodies('report')||[];
  reportBtn.disabled=!G.isAlive||nearBodies.length===0;
  reportBtn.classList.toggle('hidden', !G.isAlive || bodiesHere.length === 0);

  const targets=window.RoomExplorer?.nearby('kill')||[];
  if (killBtn) {
    if (G.role==='parasite'&&G.isAlive) {
      killBtn.classList.remove('hidden');
      killBtn.disabled=G.killCooldown>0||!targets.length;
      const target=window.RoomExplorer?.targetFor('kill');
      const txt=killBtn.querySelector('#kill-btn-text'); if(txt) txt.textContent='Kill';
      killBtn.title=target?'Attack '+target.name:'Move beside a crew member';
      killBtn.setAttribute('aria-label',target?'Kill '+target.name:'Kill: move beside a crew member');
      updateKillCooldownRing();
    } else killBtn.classList.add('hidden');
  }
  if (meetBtn) {
    meetBtn.disabled=!G.isAlive||G.isRepairing||G.isMoving;
    meetBtn.classList.toggle('hidden', !G.isAlive);
  }

  const canFix=G.activeSabotage&&G.isAlive&&G.role==='human'&&G.currentRoom===FIX_LOC[G.activeSabotage.type];
  if (fixBtn) { fixBtn.disabled=!canFix||G.isRepairing; fixBtn.classList.toggle('hidden', !canFix); const ft=fixBtn.querySelector('#fix-btn-text'); if(ft) ft.textContent=G.isRepairing?'Repairing':G.activeSabotage?`Fix ${G.activeSabotage.name}`:'Fix'; }
  reportBtn.title = !G.isAlive ? 'Ghosts cannot report bodies' : nearBodies.length ? 'Report the nearby body' : 'Move closer to the body';
  if (meetBtn) meetBtn.title = G.isAlive ? 'Call an emergency meeting' : 'Ghosts cannot call meetings';
  if (fixBtn) fixBtn.title = !G.activeSabotage ? 'No active sabotage' : canFix ? `Repair ${G.activeSabotage.name}` : `Go to ${FIX_LOC[G.activeSabotage.type]} to repair`;

  let sabBtn=document.getElementById('btn-sabotage');
  if (G.role==='parasite'&&G.isAlive) {
    if (!sabBtn) {
      sabBtn=document.createElement('button');
      sabBtn.id='btn-sabotage'; sabBtn.className='action-btn action-btn-danger'; sabBtn.onclick=openSabotagePanel;
      sabBtn.setAttribute('aria-controls', 'sabotage-panel');
      sabBtn.setAttribute('aria-expanded', 'false');
      document.getElementById('mission-command-menu')?.appendChild(sabBtn);
    }
    const remaining = Math.max(0, Math.ceil((G.sabotageReadyAt - Date.now()) / 1000));
    sabBtn.innerHTML = icon('sabotage',16) + (remaining ? ` Sabotage ${remaining}s` : ' Sabotage');
    sabBtn.disabled=!!G.activeSabotage || remaining > 0;
    sabBtn.title = remaining ? `Systems recharge in ${remaining} seconds` : G.activeSabotage ? 'Another sabotage is active' : 'Choose a station system to sabotage';
  } else {sabBtn?.remove();closeSabotagePanel(false);}

  let ventBtn=document.getElementById('btn-vent');
  if (G.role==='parasite'&&G.isAlive&&G.map?.vents) {
    const vents=(G.map.vents||[]).filter(v=>v.a===G.currentRoom||v.b===G.currentRoom);
    if (vents.length) {
      if (!ventBtn) {
        ventBtn=document.createElement('button');
        ventBtn.id='btn-vent'; ventBtn.className='action-btn action-btn-purple'; ventBtn.innerHTML=icon('vent',16)+' Vent';
        document.getElementById('action-controls')?.appendChild(ventBtn);
      }
      const origin=G.currentRoom;
      const destinations=vents.map(v=>v.a===origin?v.b:v.a);
      ventBtn.title=origin+' → '+destinations.join(' / ');
      ventBtn.setAttribute('aria-label','Vent · '+ventBtn.title);
      ventBtn.onclick=()=>{
        if(!G.isAlive || G.currentRoom!==origin || G.role!=='parasite')return;
        const dest=destinations[0];
        window.RoomExplorer?.goToAction('vent',null,()=>{
          if(socket.connected && G.currentRoom===origin && G.isAlive)
            socket.emit('vent_move',{roomId:G.roomId,playerId:G.playerId,targetRoom:dest});
        });
      };
    } else ventBtn?.remove();
  } else ventBtn?.remove();
  if(ventBtn)ventBtn.disabled=G.isMoving||G.isRepairing;

  let camBtn = document.getElementById('btn-camera');
  if (G.role === 'human' && G.isAlive && G.currentRoom === 'Security') {
    if (!camBtn) {
      camBtn = document.createElement('button');
      camBtn.id = 'btn-camera'; camBtn.className = 'action-btn action-btn-cyan'; camBtn.innerHTML = icon('camera',16)+' Cameras';
      camBtn.onclick = useCamera;
      document.getElementById('mission-command-menu')?.appendChild(camBtn);
    }
    camBtn.classList.remove('hidden');
    camBtn.disabled = G.cameraCooldown > 0 || G.isRepairing || G.isMoving;
    camBtn.innerHTML = icon('camera',16) + (G.cameraCooldown > 0 ? ` ${G.cameraCooldown}s` : ' Cameras');
    camBtn.title = G.cameraCooldown > 0 ? `Cameras recharge in ${G.cameraCooldown} seconds` : 'Monitor recent room activity';
  } else camBtn?.remove();

  let cleanBtn = document.getElementById('btn-clean');
  if (G.role === 'parasite' && G.variant === 'janitor' && G.isAlive) {
    const bodiesHere = G.visibleBodies.filter(b => b.room === G.currentRoom && !b.reported);
    if (!cleanBtn) {
      cleanBtn = document.createElement('button');
      cleanBtn.id = 'btn-clean'; cleanBtn.className = 'action-btn action-btn-clean'; cleanBtn.innerHTML = icon('clean',16)+' Clean';
      cleanBtn.onclick = () => cleanBody();
      document.getElementById('action-controls')?.appendChild(cleanBtn);
    }
    cleanBtn.classList.remove('hidden');
    cleanBtn.disabled = !(window.RoomExplorer?.nearbyBodies('clean').length) || G.janitorUsed;
    cleanBtn.classList.toggle('hidden', !bodiesHere.length || G.janitorUsed);
    cleanBtn.innerHTML = icon('clean',16) + (G.janitorUsed ? ' Used' : ' Clean');
  } else cleanBtn?.remove();

  let protectBtn = document.getElementById('btn-protect');
  if (G.role === 'human' && G.variant === 'medic' && G.isAlive) {
    if (!protectBtn) {
      protectBtn = document.createElement('button');
      protectBtn.id = 'btn-protect'; protectBtn.className = 'action-btn action-btn-protect'; protectBtn.innerHTML = icon('protect',16)+' Protect';
      protectBtn.onclick = protectPlayer;
      document.getElementById('mission-command-menu')?.appendChild(protectBtn);
    }
    protectBtn.classList.remove('hidden');
    protectBtn.disabled = G.medicUsed||!(window.RoomExplorer?.nearby('protect').length);
    protectBtn.innerHTML = icon('protect',16) + (G.medicUsed ? ' Used' : ' Protect');
    protectBtn.title = G.medicUsed ? 'Protection already used this game' : 'Protect a nearby player';
  } else protectBtn?.remove();

  let inspectBtn = document.getElementById('btn-inspect');
  if (G.role === 'human' && G.variant === 'detective' && G.isAlive) {
    if (!inspectBtn) {
      inspectBtn = document.createElement('button');
      inspectBtn.id = 'btn-inspect'; inspectBtn.className = 'action-btn action-btn-inspect'; inspectBtn.innerHTML = icon('inspect',16)+' Inspect';
      inspectBtn.onclick = inspectRoom;
      document.getElementById('mission-command-menu')?.appendChild(inspectBtn);
    }
    inspectBtn.classList.remove('hidden');
    inspectBtn.disabled = G.detectiveUsed || G.isRepairing || G.isMoving;
    inspectBtn.innerHTML = icon('inspect',16) + (G.detectiveUsed ? ' Used' : ' Inspect');
    inspectBtn.title = G.detectiveUsed ? 'Inspection already used this game' : 'Inspect recent room activity';
  } else inspectBtn?.remove();

  const experimentalOn = !!G.settings?.experimentalParasiteMechanics;
  const roomContam = G.contamination?.[G.currentRoom];
  let purgeBtn = document.getElementById('btn-purge');
  if (experimentalOn && G.role === 'human' && G.isAlive && roomContam?.level >= 1) {
    if (!purgeBtn) {
      purgeBtn = document.createElement('button');
      purgeBtn.id = 'btn-purge'; purgeBtn.className = 'action-btn action-btn-clean';
      purgeBtn.onclick = purgeContamination;
      document.getElementById('mission-command-menu')?.appendChild(purgeBtn);
    }
    purgeBtn.classList.remove('hidden');
    purgeBtn.disabled = G.isRepairing || G.isMoving;
    purgeBtn.innerHTML = icon('clean', 16) + ' Purge';
    purgeBtn.title = `Purge bio-residue in ${G.currentRoom} (${roomContam.stage || 'TRACE'})`;
  } else purgeBtn?.remove();

  let contamBtn = document.getElementById('btn-contaminate');
  if (experimentalOn && G.role === 'parasite' && G.isAlive) {
    if (!contamBtn) {
      contamBtn = document.createElement('button');
      contamBtn.id = 'btn-contaminate'; contamBtn.className = 'action-btn action-btn-danger';
      contamBtn.onclick = triggerContaminate;
      document.getElementById('mission-command-menu')?.appendChild(contamBtn);
    }
    const maxLevel = window.RoleSpec?.EXPERIMENTAL?.contaminationMaxLevel || 3;
    const atMax = (roomContam?.level || 0) >= maxLevel;
    contamBtn.classList.remove('hidden');
    contamBtn.disabled = atMax || G.isRepairing || G.isMoving;
    contamBtn.innerHTML = icon('radioactive', 16) + (atMax ? ' Max Hazard' : ' Bio-Leak');
    contamBtn.title = atMax ? 'Room already at maximum hazard level' : `Release gradual bio-leak in ${G.currentRoom}`;
  } else contamBtn?.remove();

  let spoofBtn = document.getElementById('btn-spoof');
  if (experimentalOn && G.role === 'parasite' && G.isAlive) {
    if (!spoofBtn) {
      spoofBtn = document.createElement('button');
      spoofBtn.id = 'btn-spoof'; spoofBtn.className = 'action-btn action-btn-purple';
      spoofBtn.onclick = openSpoofPicker;
      document.getElementById('mission-command-menu')?.appendChild(spoofBtn);
    }
    spoofBtn.classList.remove('hidden');
    spoofBtn.disabled = G.spoofUsed || G.isRepairing || G.isMoving;
    spoofBtn.innerHTML = icon('warning', 16) + (G.spoofUsed ? ' Used' : ' Fake Clue');
    spoofBtn.title = G.spoofUsed ? 'Fake clue already used this round' : 'Plant one decoy transit seal or vent echo';
  } else spoofBtn?.remove();

  updateActionGuidance({ bodiesHere, nearBodies, targets });
  window.dispatchEvent(new Event('game-actions-rendered'));
}

function updateActionGuidance({ bodiesHere, nearBodies, targets }) {
  const guide = document.getElementById('action-guidance');
  const text = document.getElementById('action-guidance-text');
  if (!guide || !text) return;
  if (!G.isAlive || (G.activeSabotage && G.role === 'human')) {
    guide.hidden = true;
    return;
  }
  let message = '';
  let tone = 'neutral';
  const taskHere = G.tasks.find(task => task.room === G.currentRoom && !task.isFake && !G.completedTasks.includes(task.id));
  const nextTask = G.tasks.find(task => !task.isFake && !G.completedTasks.includes(task.id));
  if (bodiesHere.length) {
    message = nearBodies.length ? '' : 'Move closer to report';
    tone = 'danger';
  } else if (G.role === 'parasite' && targets.length) {
    message = G.killCooldown > 0 ? `Target nearby: kill ready in ${Math.ceil(G.killCooldown)}s` : 'Target in range';
    tone = 'danger';
  } else if (!taskHere && nextTask) {
    message = `Next task: ${nextTask.room}`;
    tone = 'success';
  }
  guide.hidden = !message;
  if (text.textContent !== message) text.textContent = message;
  guide.dataset.tone = tone;
}

socket.on('vent_completed', (data) => {
  G.currentRoom=data.room; const me=G.players.find(p=>p.id===G.playerId); if(me) me.currentRoom=data.room;
  sfx('vent'); toast('Vented!','success'); renderStationMap(); updateHUD(); updateTaskPanel(); renderActionBar(); updateBioBanner();
  saveGameState();
});
socket.on('vent_disturbance', (data) => {
  const message = data.direction === 'exit'
    ? `Vent hatch opened in ${data.room}`
    : `Vent disturbance detected in ${data.room}`;
  toast(message, 'warning');
  addClueEvent('vent', message, data.t, data.room);
});
socket.on('contamination_updated', (data) => {
  G.contamination = data?.contamination && typeof data.contamination === 'object' ? data.contamination : {};
  updateBioBanner();
  renderActionBar();
  saveGameState();
});
socket.on('fake_clue_planted', (data) => {
  G.spoofUsed = true;
  toast(`Decoy ${data?.mode === 'vent' ? 'vent echo' : 'transit seal'} planted for ${data?.targetRoom || G.currentRoom}`, 'success', 4500);
  renderActionBar();
  saveGameState();
});

function triggerContaminate() {
  if (!G.settings?.experimentalParasiteMechanics || G.role !== 'parasite' || !G.isAlive) return;
  const doIt = () => {
    sfx('click');
    submitCrewAction('contaminate_room', { roomId: G.roomId, playerId: G.playerId });
  };
  if (window.RoomExplorer && G.map?.id) {
    const pt = RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom, G.map.id), 'sabotage');
    if (!RoomExplorer.canAt('sabotage', pt)) { RoomExplorer.goToAction('sabotage', null, doIt); return; }
  }
  doIt();
}

function purgeContamination() {
  if (!G.settings?.experimentalParasiteMechanics || G.role !== 'human' || !G.isAlive) return;
  const doIt = () => {
    sfx('click');
    submitCrewAction('purge_contamination', { roomId: G.roomId, playerId: G.playerId });
  };
  if (window.RoomExplorer && G.map?.id) {
    const scene = RoomPaths.layout(G.currentRoom, G.map.id);
    const fixPt = RoomPaths.actionPoint(scene, 'fix');
    const cleansePt = G.currentRoom === 'MedBay' ? RoomPaths.taskPoint(scene, { minigame: 'cleanse' }) : null;
    const ok = RoomExplorer.canAt('fix', fixPt) || (cleansePt && RoomExplorer.canAt('task', cleansePt));
    if (!ok) { RoomExplorer.goToAction('fix', null, doIt); return; }
  }
  doIt();
}

function openSpoofPicker() {
  if (!G.settings?.experimentalParasiteMechanics || G.role !== 'parasite' || !G.isAlive || G.spoofUsed) return;
  const submitSpoof = (mode, targetRoom) => {
    const doIt = () => {
      sfx('click');
      submitCrewAction('plant_fake_clue', { roomId: G.roomId, playerId: G.playerId, mode, targetRoom });
    };
    if (window.RoomExplorer && G.map?.id) {
      const pt = RoomPaths.actionPoint(RoomPaths.layout(G.currentRoom, G.map.id), 'sabotage');
      if (!RoomExplorer.canAt('sabotage', pt)) { RoomExplorer.goToAction('sabotage', null, doIt); return; }
    }
    doIt();
  };
  const pickRoom = (mode) => {
    openActionPicker({
      title: mode === 'vent' ? 'Vent echo sector' : 'Decoy transit sector',
      description: 'Choose which sector receives the forged reading.',
      tone: 'accent',
      options: ALL_ROOMS.map(room => ({ value: room, label: room, meta: room === G.currentRoom ? 'Current' : '', iconHtml: ROOM_ICONS[room] || '' })),
      onSelect: (opt) => submitSpoof(mode, opt.value),
    });
  };
  const options = [{ value: 'visit', label: 'Transit seal decoy', meta: 'Logs an unstable seal', iconHtml: icon('inspect', 16) }];
  if (Array.isArray(G.map?.vents) && G.map.vents.length) {
    options.push({ value: 'vent', label: 'Vent echo decoy', meta: 'Anonymous hatch echo', iconHtml: icon('vent', 16) });
  }
  if (options.length === 1) { pickRoom('visit'); return; }
  openActionPicker({
    title: 'Plant fake clue',
    description: 'One decoy per round. Forged seals carry forensic anomalies.',
    tone: 'accent',
    options,
    onSelect: (opt) => pickRoom(opt.value),
  });
}

function updatePlayersPanel() {
  const el=document.getElementById('panel-players'); if(!el) return;
  const animateCrew = window.GameMotion?.capture(el, '.player-list-item');
  el.innerHTML=G.players.map((p,i)=>`
    <div class="player-list-item${p.isAlive===false?' dead':''}" data-motion-key="${esc(p.id)}">
      <span class="player-dot" style="background:${playerColor(p.crewSeat ?? i)}"></span>
      <span class="player-list-name">${esc(p.name)}${p.id===G.playerId?' <small>(you)</small>':''}</span>
      <span class="player-list-room">${p.isAlive===false?'Dead':p.id===G.playerId || (G.roomPlayers[G.currentRoom] || []).some(nearby => nearby.id === p.id) ? esc(G.currentRoom) : !G.isAlive ? esc(p.currentRoom || 'Unknown') : 'Unobserved'}</span>
    </div>`).join('');
  animateCrew?.();
}

const SABOTAGE_ICONS = {
  lights: '<svg width="16" height="16" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5 1h6v2h2v5h-2v2H5V8H3V3h2ZM6 3v5h4V3ZM5 11h6v2H5ZM6 14h4v1H6Z"/><path d="M1 2h2v2h2v2h2v2h2v2h2v2h2v2h-2v-2h-2v-2H9V8H7V6H5V4H3V2H1Z"/></svg>',
  reactor: '<svg width="16" height="16" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M6 1h4v2h2v2h2v2h1v2h-1v2h-2v2h-2v2H6v-2H4v-2H2V9H1V7h1V5h2V3h2ZM6 4v2H4v4h2v2h4v-2h2V6h-2V4ZM6 6h4v4H6Z"/></svg>',
  doors: '<svg width="16" height="16" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5 1h6v2h1v4h2v8H2V7h2V3h1ZM6 3v4h4V3ZM4 9v4h8V9ZM7 10h2v2H7Z"/></svg>',
  comms: '<svg width="16" height="16" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M2 10h2v4H2ZM6 7h2v7H6ZM10 4h2v10h-2ZM13 1h2v13h-2Z"/><path d="M1 1h2v2h2v2h2v2h2v2h2v2h2v2h2v2h-2v-2h-2v-2h-2v-2H7V7H5V5H3V3H1Z"/></svg>',
};
const SABOTAGE_TAGS = {
  lights: '[BLACKOUT]',
  reactor: '[MELTDOWN]',
  doors: '[LOCKED]',
  comms: '[NO LINK]',
};
window.setContaminationVisual = (on) => {
  const g = document.getElementById('screen-game');
  if (g) g.dataset.contamination = on ? 'on' : '';
};

function updateBioBanner() {
  const b = document.getElementById('bio-banner');
  const t = document.getElementById('bio-text');
  const g = document.getElementById('screen-game');
  const entry = G.phase === 'gameplay' && G.settings?.experimentalParasiteMechanics
    ? G.contamination?.[G.currentRoom]
    : null;
  const level = entry && entry.level >= 1 ? Math.min(3, Math.floor(entry.level)) : 0;
  window.setContaminationVisual?.(level >= 1);
  if (g) g.dataset.bioLevel = level >= 1 ? String(level) : '';
  if (!b) return;
  if (level >= 1) {
    const stage = entry.stage || (level === 3 ? 'HAZARD' : level === 2 ? 'SPREADING' : 'TRACE');
    b.classList.remove('hidden');
    b.dataset.stage = stage;
    const detail = level === 3
      ? `Severe hazard in ${G.currentRoom}: solo tasks slowed.`
      : level === 2
        ? `Airborne spread in ${G.currentRoom}.`
        : `Residual leak in ${G.currentRoom}.`;
    const action = G.role === 'human' && G.isAlive ? ' Purge at repair console.' : '';
    if (t) {
      t.innerHTML = `<span class="bio-tag">${esc(`[BIO: ${stage}]`)}</span> <span class="bio-msg">${esc(detail + action)}</span>`;
    }
  } else {
    b.classList.add('hidden');
    delete b.dataset.stage;
  }
}

function updateSabotageBanner() {
  const b=document.getElementById('sabotage-banner');
  const t=document.getElementById('sabotage-text');
  const iconWrap=b?.querySelector('.sabotage-icon');
  if (!b) return;
  if (G.activeSabotage) {
    const type=G.activeSabotage.type;
    b.classList.remove('hidden');
    b.dataset.kind=type;
    if(iconWrap&&SABOTAGE_ICONS[type]) iconWrap.innerHTML=SABOTAGE_ICONS[type];
    const tag=SABOTAGE_TAGS[type]||'';
    const label=type==='comms'?'Crew radio and help offline':G.activeSabotage.name;
    const msg=label+': repair at '+FIX_LOC[type];
    if(t){
      t.innerHTML=(tag?'<span class="sabotage-tag">'+esc(tag)+'</span> ':'')+'<span class="sabotage-msg">'+esc(msg)+'</span>';
    }
  } else {
    b.classList.add('hidden');
    delete b.dataset.kind;
    stopReactorCountdown();
  }
}

function stopEventCountdown() {
  if (G.eventCountdownInterval) {
    clearInterval(G.eventCountdownInterval);
    G.eventCountdownInterval = null;
  }
  const el = document.getElementById('event-countdown');
  if (el) el.classList.add('hidden');
}

function startEventCountdown(remainingMs) {
  const el = document.getElementById('event-countdown');
  stopEventCountdown();
  const ms = Math.max(0, Number(remainingMs) || 0);
  if (!el || !Number.isFinite(ms) || ms <= 0) return;
  const deadlinePerf = performance.now() + ms;
  el.classList.remove('hidden');
  el.innerHTML = icon('clock', 14) + ' <span id="event-countdown-num"></span>s';
  const num = document.getElementById('event-countdown-num');
  const tick = () => {
    const secs = Math.max(0, Math.ceil((deadlinePerf - performance.now()) / 1000));
    if (num) num.textContent = String(secs);
    if (!secs) stopEventCountdown();
  };
  G.eventCountdownInterval = setInterval(tick, 250);
  tick();
}

function updateEventBanner() {
  const b = document.getElementById('event-banner');
  const t = document.getElementById('event-text');
  const iconWrap = b?.querySelector('.event-icon');
  const ev = G.phase === 'gameplay' ? G.stationEvent : null;
  if (!b) return;
  if (ev && ev.id) {
    b.classList.remove('hidden');
    b.dataset.state = ev.phase === 'active' ? 'active' : 'warning';
    b.dataset.event = ev.id;
    const iconKey = ev.icon || 'warning';
    if (iconWrap) iconWrap.innerHTML = icon(iconKey, 16) || icon('warning', 16);
    const tag = ev.phase === 'active' ? `[EVENT: ${ev.tag || 'ACTIVE'}]` : `[${ev.warningTag || 'EVENT WARNING'}]`;
    const msg = ev.phase === 'active'
      ? (ev.description || `${ev.label || 'Station event'} active.`)
      : `${ev.label || 'Station event'} incoming. ${ev.description || ''}`.trim();
    if (t) t.innerHTML = `<span class="event-tag">${esc(tag)}</span> <span class="event-msg">${esc(msg)}</span>`;
  } else {
    b.classList.add('hidden');
    delete b.dataset.state;
    delete b.dataset.event;
    stopEventCountdown();
  }
}

function initDeadOverlay() {
  cancelCrewInteractGesture();
  let d=document.querySelector('.dead-overlay');
  if (!G.isAlive&&!d) { d=document.createElement('div'); d.className='dead-overlay'; document.body.appendChild(d); }
  if (G.isAlive&&d)   d.remove();
  if (!document.querySelector('.lights-out-overlay')) { const lo=document.createElement('div'); lo.className='lights-out-overlay'; document.body.appendChild(lo); }
  if (!document.querySelector('.comms-glitch-overlay')) { const cg=document.createElement('div'); cg.className='comms-glitch-overlay'; document.body.appendChild(cg); }
  updateGhostBanner();
}

function updateGhostBanner() {
  let el=document.getElementById('ghost-banner');
  const show=!G.isAlive && G.phase==='gameplay';
  const onGame=document.getElementById('screen-game')?.classList.contains('active');
  if (show && onGame) {
    if (!el) {
      el=document.createElement('div'); el.id='ghost-banner'; el.className='ghost-banner';
      el.innerHTML='<div class="ghost-chip">'+icon('skull',16)+' YOU ARE A GHOST</div>'+
        '<div class="ghost-sub">Observe and speak with other ghosts (C). You cannot move, work, report or vote. Unfinished crew tasks are reassigned.</div>';
      const alerts=document.getElementById('hud-alerts');
      if (alerts) alerts.appendChild(el);
      else document.querySelector('#screen-game .hud-top')?.after(el);
      window.Incident?.ghost(el);
    }
  } else if (el) el.remove();
}

function startReactorCountdown(duration) {
  const el=document.getElementById('reactor-countdown'); if(!el) return;
  stopReactorCountdown();
  const remaining = Math.max(0, Number(duration) || 0);
  if (!Number.isFinite(remaining) || remaining <= 0) return;
  const deadlinePerf = performance.now() + remaining;
  el.classList.remove('hidden');
  el.innerHTML=icon('radioactive',14)+' <span class="reactor-countdown-val"><span id="reactor-countdown-num"></span>s</span>';
  const number = document.getElementById('reactor-countdown-num');
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((deadlinePerf - performance.now()) / 1000));
    number.textContent = seconds;
    if (!seconds) stopReactorCountdown();
  };
  G.reactorCountdownInterval=setInterval(tick,250);
  tick();
}
function stopReactorCountdown() {
  if(G.reactorCountdownInterval){clearInterval(G.reactorCountdownInterval);G.reactorCountdownInterval=null;}
  document.getElementById('reactor-countdown')?.classList.add('hidden');
  window.ParasiteAudio?.sfx?.stopReactorLoop?.();
}

function clearPhaseTimers() {
  for (const key of ['meetingTimer', 'votingTimer', 'resultsTimer']) {
    clearInterval(G[key]);
    G[key] = null;
  }
}

const SESS_KEY='parasite_session_v4';
const GAME_STATE_KEY='parasite_game_state_v1';
const REPLACED_SESSIONS_KEY = 'parasite_replaced_sessions_v1';
let sessionToRestore = readSavedSession(SESS_KEY);
let replacedSessions = [];
try {
  const saved = JSON.parse(sessionStorage.getItem(REPLACED_SESSIONS_KEY));
  if (Array.isArray(saved)) replacedSessions = saved;
} catch (_) {}

function sameSession(first, second) {
  return Boolean(first?.roomId && first.roomId === second?.roomId && first.playerId && first.playerId === second.playerId);
}

function isReplacedSession(session) {
  return replacedSessions.some(replaced => sameSession(replaced, session));
}

function saveSession() {
  if (!G.roomId || !G.playerId || isReplacedSession(G)) return;
  try {
    const data = {
      roomId: G.roomId, playerId: G.playerId, playerName: G.playerName,
      phase: G.phase,
      currentRoom: G.currentRoom, isHost: G.isHost,
    };
    localStorage.setItem(SESS_KEY, JSON.stringify(data));
  } catch(e) {}
}

function saveGameState() {
  if (!G.roomId || !G.playerId || isReplacedSession(G)) return;
  try {
    const data = {
      playerId: G.playerId, playerName: G.playerName, roomId: G.roomId, settings: G.settings, hostId: G.hostId, sabotageReadyAt: G.sabotageReadyAt,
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
    // A new tab must request its private assignment from the server first.
    const snapshot = G.phase === 'role_reveal'
      ? {roomId:G.roomId, playerId:G.playerId, playerName:G.playerName, phase:G.phase}
      : data;
    localStorage.setItem(GAME_STATE_KEY, JSON.stringify(snapshot));
  } catch(e) {}
}

function readSavedSession(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (data?.roomId && data.playerId) return data;
  } catch (_) {}
  return null;
}

function clearSession() {
  try {
    localStorage.removeItem(SESS_KEY);
    localStorage.removeItem(GAME_STATE_KEY);
  } catch(e) {}
}

function resetClientSession() {
  clearTimeout(reconnectTimer);
  reconnectAttempts = 0;
  sessionToRestore = null;
  if (entryPending) setEntryPending(entryPending, false);
  finishRoundStart();
  finishLobbyExit();
  finishMeetingRequest();
  finishGameExit();
  loading.end();
  closeGameExitDialog(true, false);
  _pauseReturnScreen = null;
  _pauseFromPause = false;
  roleRevealEndsAt = 0;
  roleRevealEndsPerf = 0;
  revealId = null;
  assignmentReceived = false;
  pendingBriefing = null;
  window.RoleBriefing?.end();
  resetTaskSession();
  G.taskAssist = null;
  G.activeStationTasks = {};
  clearPhaseTimers();
  clearGameOverTimers();
  clearAllSabotageFx();
  G.sabotageReadyUntilPerf = 0;
  G.lastSabotageAlarmText = '';
  stopCameraCooldown();
  if (G.killCooldownTimer) clearInterval(G.killCooldownTimer);
  G.killCooldownTimer = null;
  Object.values(G.bodyDecayTimers).forEach(clearTimeout);
  if (movementFrame !== null) cancelAnimationFrame(movementFrame);
  movementFrame = null;
  setMovementRoute(null);
  clearTimeout(actionFeedbackTimer);
  actionFeedbackTimer = null;
  document.getElementById('action-feedback')?.setAttribute('hidden', '');
  document.getElementById('action-guidance')?.classList.remove('hidden');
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
    contamination: {}, spoofUsed: false,
    stationEvent: null,
    pendingTaskId: null, activeTaskId: null,
    taskStartTimer: null, taskCompletionPending: false, taskCancelPending: false,
    clueEvents: [], bodyDecayTimers: {}, settings: {}, roomPlayers: {}, sabotageReadyAt: 0,
    arrival: null, isRepairing: false,
  });
  cancelCrewInteractGesture();
  stopEventCountdown();
  updateBioBanner();
  updateEventBanner();
  window.RoomExplorer?.reset();
  document.getElementById('chat-messages')?.replaceChildren();
  document.getElementById('meeting-messages')?.replaceChildren();
  drafts.clear();activeChannel='';clearPendingChatMessage();
  const chatDraft = document.getElementById('chat-input');
  if (chatDraft) {
    chatDraft.value = '';
    updateChatCounter(chatDraft, 'chat-char-count');
  }
  updateChatConnectionState();
}

function currentSession() {
  return G.roomId && G.playerId ? G : sessionToRestore;
}

function reconnectSession() {
  const session = currentSession();
  if (!session || isReplacedSession(session)) return null;
  return { roomId: session.roomId, playerId: session.playerId };
}

let reconnectAttempts = 0;
let reconnectTimer;

function retryConnection(session = reconnectSession()) {
  clearTimeout(reconnectTimer);
  reconnectAttempts = 0;
  if (session) {
    loading.update({
      stage: 'restore',
      title: 'Reconnecting',
      detail: 'Retrying radio link to restore your session…',
      failed: false,
    });
    if (socket.connected) socket.emit('attempt_reconnect', session);
    else socket.disconnect().connect();
  } else {
    loading.update({
      stage: 'connection',
      title: 'Contacting station',
      detail: 'Retrying radio link to the station…',
      failed: false,
    });
    socket.disconnect().connect();
  }
}

function showConnectionWait(session, { failed = false, title = null, detail = null } = {}) {
  setChatOpen(false, false);
  if (document.getElementById('screen-session-replaced')?.classList.contains('active')) return;
  if (!session) {
    const recovery = {
      label: 'Retry connection',
      delay: failed ? 0 : 4000,
      run: () => retryConnection(null),
    };
    const secondaryRecovery = {
      label: 'Continue to menu',
      delay: failed ? 0 : 5000,
      run: () => loading.end('connection'),
    };
    if (loading.stage === 'boot' || loading.stage === 'connection') {
      loading.update({
        stage: 'connection',
        title: title ?? 'Contacting station',
        detail: detail ?? 'Waiting for a radio link.',
        failed,
        recovery,
        secondaryRecovery,
      });
    } else {
      loading.begin('connection', {
        title: title ?? undefined,
        detail: detail ?? undefined,
        failed,
        recovery,
        secondaryRecovery,
      });
    }
    return;
  }
  const recovery = {
    label: 'Retry connection',
    delay: failed ? 0 : 4000,
    run: () => {
      const current = reconnectSession();
      if (!sameSession(current, session)) return;
      retryConnection(current);
    },
  };
  const secondaryRecovery = {
    label: 'Reload game',
    delay: failed ? 0 : 8000,
    run: () => location.reload(),
  };
  if (loading.stage === 'restore' || loading.stage === 'boot') {
    loading.update({
      stage: 'restore',
      compact: !!document.querySelector('#screen-game.active'),
      title: title ?? 'Reconnecting',
      detail: detail ?? 'Restoring your session.',
      failed,
      recovery,
      secondaryRecovery,
    });
  } else {
    loading.begin('restore', {
      compact: !!document.querySelector('#screen-game.active'),
      title: title ?? undefined,
      detail: detail ?? undefined,
      failed,
      recovery,
      secondaryRecovery,
    });
  }
}

socket.on('connect', () => {
  clearTimeout(reconnectTimer);
  reconnectAttempts = 0;
  updateChatConnectionState();
  const session = reconnectSession();
  if (session) {
    showConnectionWait(session, { title: 'Reconnecting', detail: 'Restoring your session…', failed: false });
    socket.emit('attempt_reconnect', session);
  } else {
    loading.end('boot');
    loading.end('connection');
    loading.end('restore');
  }
});

socket.on('connect_error', () => {
  updateChatConnectionState();
  const session = reconnectSession();
  if (document.getElementById('screen-session-replaced')?.classList.contains('active')) return;
  if (!session && !['boot', 'connection', 'create', 'join', 'round'].includes(loading.stage)) return;
  showConnectionWait(session, {
    failed: true,
    title: 'Connection failed',
    detail: 'Could not reach the station. Check your connection and retry.',
  });
});

socket.io?.on?.('reconnect_attempt', (attempt) => {
  if (!['boot', 'connection', 'restore', 'round'].includes(loading.stage)) return;
  const session = reconnectSession();
  showConnectionWait(session, {
    failed: false,
    title: session ? 'Reconnecting' : 'Contacting station',
    detail: `Retrying radio link (attempt ${attempt})…`,
  });
});

socket.io?.on?.('reconnect_error', () => {
  if (!['boot', 'connection', 'restore', 'round'].includes(loading.stage)) return;
  const session = reconnectSession();
  showConnectionWait(session, {
    failed: true,
    title: 'Connection failed',
    detail: 'Station link could not be established. Check your connection and retry.',
  });
});

socket.io?.on?.('reconnect_failed', () => {
  if (!['boot', 'connection', 'restore', 'round'].includes(loading.stage)) return;
  const session = reconnectSession();
  showConnectionWait(session, {
    failed: true,
    title: 'Connection failed',
    detail: 'Automatic reconnection stopped. Retry to reconnect.',
  });
});

socket.on('session_replaced', (data) => {
  if (!data?.roomId || !data.playerId || isReplacedSession(data)) return;
  replacedSessions.push({ roomId: data.roomId, playerId: data.playerId });
  try { sessionStorage.setItem(REPLACED_SESSIONS_KEY, JSON.stringify(replacedSessions)); } catch (_) {}
  if (!sameSession(currentSession(), data)) return;
  resetClientSession();
  showScreen('screen-session-replaced');
});

socket.on('reconnect_success', (d) => {
  if (isReplacedSession(d)) return;
  const resumingReveal = d.phase === 'role_reveal' && revealId !== null && d.revealId === revealId;
  if (d.phase === 'role_reveal' && (G.phase !== 'lobby' && G.phase !== 'role_reveal' ||
      revealId !== null && d.revealId !== revealId)) return;
  clearTimeout(reconnectTimer);
  sessionToRestore = null;
  loading.end('restore');
  resetTaskSession();
  if (!document.getElementById('minigame-modal')?.classList.contains('hidden')) closeMinigame(false);
  G.isRepairing = false;
  hideFixProgress();
  Object.assign(G,{playerId:d.playerId,roomId:d.roomId,role:d.role,variant:d.variant,
    isAlive:!!d.isAlive,currentRoom:d.currentRoom||'Lab',tasks:d.tasks||[],
    completedTasks:d.completedTasks||[],players:d.players||[],phase:d.phase,
    teammates:d.role==='parasite' ? d.parasiteIds||[] : [],doors:d.doors||{},activeSabotage:d.activeSabotage||null,
    killCooldown:d.killCooldownRemaining || 0,hasVoted:false,votePending:false,votedFor:null,map:d.map||G.map,
    settings:d.settings || G.settings, hostId:d.hostId, sabotageReadyAt:d.sabotageReadyAt || 0,
    medicUsed:d.variant==='medic' && !!d.abilityUsed?.medic,detectiveUsed:d.variant==='detective' && !!d.abilityUsed?.detective,
    janitorUsed:d.variant==='janitor' && !!d.abilityUsed?.janitor,
    spoofUsed:d.role==='parasite' && !!d.abilityUsed?.spoof,
    contamination:d.contamination && typeof d.contamination==='object' ? d.contamination : {},
    stationEvent:d.stationEvent && d.stationEvent.id ? d.stationEvent : null,
    clueEvents:G.clueEvents||[]});
  setSabotageCooldownFromServer(
    { sabotageCooldownRemainingMs: d.sabotageCooldownRemainingMs, readyAt: d.sabotageReadyAt, serverNow: d.serverNow },
    0,
  );
  setMovementRoute(d.movement);
  if (G.isMoving) window.RoomExplorer?.close(false);
  G.isHost=d.hostId===d.playerId;
  if (d.phase === 'game_over' && d.gameOver) {
    renderGameOver(d.gameOver);
    return;
  }
  if (G.role==='parasite' && G.isAlive) {
    G.killCooldownMax = d.killCooldownMax || G.killCooldownMax || 45;
    if (G.killCooldownTimer) clearInterval(G.killCooldownTimer);
    if (G.killCooldown > 0) startKillCooldown();
  }
  startCameraCooldown(d.cameraCooldownRemaining || 0);
  recalcProgress();
  saveSession();
  saveGameState();
  const el=document.getElementById('lobby-room-code'); if(el) el.textContent=d.roomId;
  if(d.phase==='role_reveal') {
    const remaining = Math.max(0, Number(d.revealRemainingMs) || 0);
    if (resumingReveal && assignmentReceived && document.querySelector('#screen-role.active:not(.fade-out)')) {
      setRoleRevealRemaining(remaining, { clamp: true });
      window.RoleBriefing?.resume(getRoleRevealRemaining(), revealDuration, true);
      return;
    }
    setRoleRevealRemaining(remaining);
    revealDuration = d.revealDuration ?? remaining;
    revealId = d.revealId ?? null;
    assignmentReceived = true;
    renderRoleAssignment(d, true);
    showScreen('screen-role');
  }
  else if(d.phase==='lobby'){showScreen('screen-lobby');updateLobbyControls();renderLobby();}
  else if(d.phase==='gameplay'){
    showScreen('screen-game');renderStationMap();updateHUD();updateTaskPanel();updateTaskBar();renderActionBar();updateSabotageBanner();updateBioBanner();updateEventBanner();
    if(G.stationEvent)startEventCountdown(remainingFromServer(G.stationEvent,G.stationEvent.remainingMs||0));
    initDeadOverlay();renderClueFeed();
  }
  else if (d.phase==='meeting') {
    const meeting = d.meeting || {};
    G.hasVoted=false; G.votePending=false; G.votedFor=null;
    const title=document.getElementById('meeting-title');
    const sub=document.getElementById('meeting-sub');
    const alert=document.getElementById('meeting-alert');
    if (title) title.innerHTML = meeting.reason==='body_reported' ? 'BODY FOUND' : 'EMERGENCY HEARING';
    if (sub) sub.textContent = meeting.reason==='body_reported'
      ? `${meeting.callerName || 'A player'} reported a body`
      : `Called by ${meeting.callerName || 'a crew member'}`;
    if (alert) {
      const copy = G.activeSabotage?.type === 'reactor' ? 'REACTOR MELTDOWN – PAUSED DURING HEARING' : meeting.reason === 'body_reported' ? 'BODY REPORTED – REVIEW MOVEMENT RECORDS.' : '';
      alert.textContent = copy;
      alert.classList.toggle('hidden', !copy);
    }
    updateMeetingHud(meeting.callerName);
    const messages = document.getElementById('meeting-messages');
    if (messages) {
      messages.replaceChildren();
      for (const message of meeting.messages || []) {
        appendChatMessage(messages, { ...message, isDead: !G.isAlive });
      }
    }
    renderMeetingPreview();
    showScreen('screen-meeting');
    window.Incident?.meeting(meeting,false);
    if (messages) messages.scrollTop = messages.scrollHeight;
    startCountdown('meeting-timer', remainingFromServer(meeting, meeting.remainingMs ?? meeting.duration ?? 30000));
    renderClueFeed();
  } else if (d.phase==='voting') {
    const voting = d.voting || {};
    G.votingPlayers = voting.players || G.players.filter(player => player.isAlive !== false);
    G.ballotId=voting.ballotId; G.hasVoted = !!voting.hasVoted; G.votePending=false; G.votedFor = voting.votedFor || null;
    showScreen('screen-voting');
    renderVoteGrid(G.votingPlayers);
    updateVoteProgress(voting.votedCount, voting.totalAlive || G.votingPlayers.length);
    const lockedTarget = G.votedFor === 'skip'
      ? 'Skip'
      : G.votingPlayers.find(player => player.id === G.votedFor)?.name;
    updateVoteSelectionStatus(
      G.hasVoted
        ? (lockedTarget ? `Vote locked: ${lockedTarget}` : 'Vote locked')
        : G.isAlive ? 'Select one player or skip' : 'Spectating the vote',
    );
    startCountdown('voting-timer', remainingFromServer(voting, voting.remainingMs ?? voting.duration ?? 20000));
    renderClueFeed();
  }
  else if(d.phase==='results'){if (d.results) renderVotingResults(d.results); else showScreen('screen-results');}
  else showScreen('screen-lobby');
  updateBioBanner();
  updateEventBanner();
  toast('Reconnected!','success');
  updateChatConnectionState();
  clearAllSabotageFx();
  if (d.phase === 'gameplay') {
    const sabotage = G.activeSabotage;
    if (sabotage?.type === 'lights') document.querySelector('.lights-out-overlay')?.classList.add('active');
    if (sabotage?.type === 'comms') document.querySelector('.comms-glitch-overlay')?.classList.add('active');
    if (sabotage?.type === 'reactor') {
      const remaining = remainingFromServer({ ...sabotage, serverNow: d.serverNow }, 0);
      if (remaining > 0) {
        startReactorCountdown(remaining);
        syncReactorAudioLoop();
      }
    }
  }
});

socket.on('reconnect_failed', (d) => {
  if (!reconnectSession()) return;
  console.warn('[RECONNECT] failed:', d?.reason);
  const terminalReconnectFailure = d?.reason === 'Room no longer exists' || d?.reason === 'Session expired';
  if (terminalReconnectFailure || reconnectAttempts >= 3) {
    clearSession();
    resetClientSession();
    showScreen('screen-landing');
    toast(terminalReconnectFailure ? 'This session has ended.' : 'Could not reconnect. Session lost.', 'error', 8000);
    return;
  }
  reconnectAttempts++;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    const session = reconnectSession();
    if (session && socket.connected) socket.emit('attempt_reconnect', session);
  }, 1500);
});
socket.on('disconnect', () => {
  window.RoleBriefing?.protect();
  window.ParasiteAudio?.setScene?.('');
  stopReactorCountdown();
  clearTimeout(reconnectTimer);
  if (entryPending) setEntryPending(entryPending, false, 'Connection lost. Try again when the station reconnects.');
  if (startingRound) finishRoundStart();
  if (_exitLobbyPending) finishLobbyExit();
  if (pendingMeetingRequest) finishMeetingRequest();
  if (_gameExitPending) finishGameExit();
  if (pendingMeetingChat) {
    const failed = pendingMeetingChat;
    pendingMeetingChat = null;
    const inp = document.getElementById('meeting-chat-input');
    if (inp && !inp.value.trim()) {
      inp.value = failed.message;
      updateChatCounter(inp, 'meeting-char-count');
    }
  }
  showConnectionWait(reconnectSession());
  updateChatConnectionState();
});
socket.on('error', (d) => {
  if (_exitLobbyPending && (!d?.context || d.context === 'leave_room')) finishLobbyExit();
  if (pendingMeetingRequest && (!d?.context || d.context === pendingMeetingRequest)) finishMeetingRequest();
  if (entryPending && (!d?.context || d.context === entryPending + '_room')) {
    const kind = entryPending;
    const message = {
      'Room not found': 'Room not found. Check the room code.',
      'Room is full': 'Room is full. Ask the host for another room.',
      'Game already started': 'This round has started. Wait for the next lobby.',
    }[d.message] || d.message || 'Could not enter the station. Try again.';
    setEntryPending(kind, false, message);
    const field = kind === 'join' && !/name/i.test(message) ? 'join-code' : kind + '-name';
    document.getElementById(field)?.focus({preventScroll: true});
  }
  if (G.phase === 'lobby') {
    if (startingRound) finishRoundStart();
    renderLobby();
  }
  if (d?.context === 'exit_game') {
    finishGameExit();
    requestAnimationFrame(() => document.getElementById('btn-confirm-game-exit')?.focus());
  }
  const chatFailure = failPendingChatMessage(d);
  if (G.phase==='voting'&&G.votePending) {
    G.votePending=false;
    if (d?.message === 'Already voted') {
      G.hasVoted=true;
      renderVoteGrid(G.votingPlayers);
      updateVoteSelectionStatus('Vote locked');
    } else {
      G.votedFor=null;
      renderVoteGrid(G.votingPlayers);
      updateVoteSelectionStatus('Vote failed - choose again');
    }
  }
  if (!chatFailure || !isChatOpen()) toast(d.message||'Error','error');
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
  if(e.isComposing||e.keyCode===229)return;
  if (isChatOpen()) {
    if (chatCloseMotion) {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
    } else if (e.key === 'Tab') trapFocus(document.getElementById('chat-panel'), e);
    else if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      if (!e.isComposing) setChatOpen(false);
    }
    return;
  }
  if (loading.visible || e.target.closest?.('dialog[open]')) return;
  const picker = document.querySelector('.action-picker-overlay:not(.is-closing)');
  const minigame = document.getElementById('minigame-modal');
  const gameExitDialog = document.getElementById('game-exit-dialog');
  const isGameExitOpen = !!gameExitDialog && !gameExitDialog.classList.contains('hidden');
  if (e.key === 'Tab') {
    if (isGameExitOpen) { trapFocus(gameExitDialog, e); return; }
    if (picker) { trapFocus(picker, e); return; }
    if (minigame && !minigame.classList.contains('hidden')) { trapFocus(minigame, e); return; }
    if (evidenceOpen) { trapFocus(document.getElementById('evidence-drawer'), e); return; }
    const sabotage = document.getElementById('sabotage-panel');
    if (sabotage && !sabotage.classList.contains('hidden')) { trapFocus(sabotage, e); return; }
    const panel = document.getElementById('side-panel');
    if (isMobileGameLayout() && panel?.classList.contains('open')) { trapFocus(panel, e); return; }
  }
  if (e.defaultPrevented) return;
  if (e.key === 'Escape' && e.repeat) return;
  if (e.key==='Escape') {
    e.preventDefault();
    if(document.getElementById('screen-how').classList.contains('active')){howToBack();return;}
    if (isGameExitOpen) { closeGameExitDialog(); return; }
    if (closeCommandMenu()) return;
    if (closeActionPicker()) return;
    if (minigame && !minigame.classList.contains('hidden')) { cancelMinigame(); return; }
    if (closeEvidence()) return;
    if (closeSabotagePanel()) return;
    if (document.getElementById('side-panel')?.classList.contains('open')) { closeGamePanel(); return; }
    if (!isMobileGameLayout() && desktopConsoleOpen && document.getElementById('screen-game')?.classList.contains('active')) { closeGamePanel(); return; }
    if (document.getElementById('screen-pause')?.classList.contains('active')) { closePause(); return; }
    if ((G.phase==='gameplay'||G.phase==='meeting'||G.phase==='voting') && !_pauseReturnScreen) { openPause(); return; }
    if (closeSabotagePanel()) return;
    closeGamePanel(); setChatOpen(false);
    return;
  }
  if (document.documentElement.dataset.letters==='off' && e.code.startsWith('Key')) return;
  const shortcut=window.flightCode?.(e.code)??e.code;
  if (evidenceOpen) {
    if (shortcut==='KeyQ' && !e.repeat && !isTyping()) { e.preventDefault(); closeEvidence(); }
    return;
  }
  if (isGameExitOpen || picker || (minigame && !minigame.classList.contains('hidden'))) return;
  if (e.key==='Enter') {
    if (document.activeElement?.id==='meeting-chat-input') { e.preventDefault(); sendMeetingChat(); }
    else if (document.activeElement?.id==='join-code')     joinRoom();
    else if (document.activeElement?.id==='join-name')     joinRoom();
    else if (document.activeElement?.id==='create-name')   createRoom();
  }

  if (!e.repeat && !e.isComposing && !isTyping() && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = shortcut.startsWith('Key')?shortcut.slice(3).toLowerCase():'';
    const onGame = document.getElementById('screen-game')?.classList.contains('active');
    if (k==='m') toggleMute();
    else if (k==='t' && onGame && G.phase==='gameplay') toggleMissionPanel('tasks');
    else if (k==='p' && onGame && G.phase==='gameplay') toggleMissionPanel('players');
    else if (k==='c' && onGame && G.phase==='gameplay') toggleChat();
    else if (k==='q' && !e.repeat && onGame && G.phase==='gameplay') toggleEvidence();
    else if (k==='h' && !e.repeat && onGame && G.phase==='gameplay') toggleCommandMenu();
  }
});

document.getElementById('mission-command-menu')?.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  closeCommandMenu(false);
  document.getElementById('btn-actions')?.focus({preventScroll:true});
}, true);
document.addEventListener('pointerdown', event => {
  if (!document.getElementById('mission-actions')?.contains(event.target)) closeCommandMenu(false);
});
document.getElementById('mission-actions')?.addEventListener('focusout', event => {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeCommandMenu(false);
});
const missionActionsMenu = document.getElementById('mission-actions');
if (missionActionsMenu) {
  const syncCommandMenuInert = () => {
    const panel = missionActionsMenu.querySelector('.mission-command-menu');
    if (panel) panel.inert = !missionActionsMenu.open;
  };
  missionActionsMenu.addEventListener('toggle', syncCommandMenuInert);
  // Keep inert synced before the queued native <details> toggle event fires.
  new MutationObserver(syncCommandMenuInert).observe(missionActionsMenu, { attributes: true, attributeFilter: ['open'] });
}

(function initClient() {
  const savedState = readSavedSession(GAME_STATE_KEY);
  sessionToRestore ??= savedState;
  if (isReplacedSession(sessionToRestore)) {
    loading.end();
    showScreen('screen-session-replaced');
  } else if (sameSession(savedState, sessionToRestore)) {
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
    G.spoofUsed = !!savedState.spoofUsed;
    G.contamination = savedState.contamination && typeof savedState.contamination === 'object' ? savedState.contamination : {};
    G.stationEvent = null;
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
      updateBioBanner();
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
    enhanceNumberInputs();
    setInterval(() => {
      if (G.phase !== 'gameplay' || G.role !== 'parasite' || !G.sabotageReadyAt) return;
      if (Date.now() >= G.sabotageReadyAt) G.sabotageReadyAt = 0;
      renderActionBar();
    }, 1000);
    setInterval(() => document.querySelectorAll('[data-evidence-expires]').forEach(element => {
      element.textContent = `${Math.max(0, Math.ceil((Number(element.dataset.evidenceExpires) - Date.now()) / 1000))}s`;
    }), 1000);
    document.querySelectorAll('.screen').forEach(screen => { screen.inert = !screen.classList.contains('active'); });
    const initialPanel = document.getElementById('side-panel');
    if (initialPanel) initialPanel.inert = true;
    setDesktopConsoleOpen(false);
    document.querySelectorAll('.seg button[data-v]').forEach(button => button.setAttribute('aria-pressed', String(button.classList.contains('sel'))));
    document.querySelectorAll('#create-name, #join-name, #join-code').forEach(input => input.addEventListener('input', () => {
      const feedback = document.getElementById(input.id.startsWith('create') ? 'create-feedback' : 'join-feedback');
      if (feedback) feedback.textContent = '';
    }));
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
        document.getElementById('mobile-panel-backdrop')?.classList.add('hidden');
        setDesktopConsoleOpen(desktopConsoleOpen);
      } else if (!panel?.classList.contains('open')) {
        if (panel) panel.inert = true;
        panel?.setAttribute('aria-hidden', 'true');
      }
    });

    document.addEventListener('pointerdown', (e) => {
      const b = e.target.closest && e.target.closest('button, .btn, .room-cell, .task-item, .vote-card, .sab-btn');
      if (b && !b.disabled) sfx('click');
    }, { passive: true });
    if (socket.connected) loading.end('boot');
    else showConnectionWait(reconnectSession());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();


// Keep presentation preferences local. The server owns all match state.
function setupDisplayControls() {
  const status = document.querySelector('.link-state');
  if (status) {
    const syncLink = (label) => {
      status.textContent = label || (socket.connected ? 'Connected' : 'Connecting…');
      status.classList.toggle('online', socket.connected);
    };
    socket.on('connect', () => syncLink('Connected'));
    socket.on('disconnect', () => syncLink('Connecting…'));
    socket.on('connect_error', () => syncLink('Offline · retry'));
    socket.io?.on?.('reconnect_attempt', () => syncLink('Reconnecting…'));
    syncLink();
  }

  const settings = document.querySelector('#audio-settings-panel');
  for (const [key, label] of [['lowFx', 'Low graphics'], ['still', 'Reduce motion']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'audio-settings-row audio-settings-toggle';
    button.dataset.preference = key;
    button.innerHTML = `<span class="audio-settings-label">${label}</span><span class="audio-settings-switch" aria-hidden="true"></span>`;
    const apply = enabled => {
      document.documentElement.dataset[key] = enabled ? 'on' : 'off';
      button.setAttribute('aria-pressed', String(enabled));
      button.classList.toggle('active', enabled);
      if (enabled) window.GameMotion?.cancel();
    };
    let enabled = false;
    try { enabled = localStorage.getItem('parasite_' + key) === 'on'; } catch {}
    apply(enabled);
    button.addEventListener('click', () => {
      enabled = !enabled;
      apply(enabled);
      try { localStorage.setItem('parasite_' + key, enabled ? 'on' : 'off'); } catch {}
    });
    settings.append(button);
  }

  const code = document.querySelector('#join-code');
  code.addEventListener('paste', event => {
    const value = event.clipboardData?.getData('text').replace(/[\s-]/g, '').toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(value)) {
      event.preventDefault();
      code.value = value;
      code.dispatchEvent(new Event('input',{bubbles:true}));
    }
  });
}
setupDisplayControls();
