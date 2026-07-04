const socket = io();

/* ---- Stage 2: audio + fx helpers (additive, does not touch game logic) --- */
const Audio2 = window.ParasiteAudio || {
  sfx: new Proxy({}, { get: () => () => {} }),
  unlock: () => {},
  setMuted: () => {},
  setVolume: () => {},
  isMuted: () => false,
  getVolume: () => 0.6,
};

function playSfx(name) {
  try {
    if (Audio2.sfx[name]) Audio2.sfx[name]();
  } catch (e) {
    /* audio is best-effort, never break gameplay */
  }
}

function setAppFx(className, on) {
  const app = document.getElementById("app");
  if (!app) return;
  app.classList.toggle(className, !!on);
}

// Click sound on every button in the app (delegated, so it also covers
// buttons rendered dynamically later).
document.addEventListener(
  "click",
  (e) => {
    const btn = e.target.closest("button");
    if (btn) playSfx("click");
  },
  true
);

function initAudioControls() {
  const muteBtn = document.getElementById("mute-toggle-btn");
  const volSlider = document.getElementById("volume-slider");
  const iconOn = document.getElementById("icon-sound-on");
  const iconOff = document.getElementById("icon-sound-off");
  if (!muteBtn || !volSlider) return;

  function refreshIcon() {
    const muted = Audio2.isMuted();
    muteBtn.classList.toggle("is-muted", muted);
    if (iconOn) iconOn.style.display = muted ? "none" : "";
    if (iconOff) iconOff.style.display = muted ? "" : "none";
  }

  volSlider.value = Math.round(Audio2.getVolume() * 100);
  refreshIcon();

  muteBtn.addEventListener("click", () => {
    Audio2.setMuted(!Audio2.isMuted());
    refreshIcon();
  });

  volSlider.addEventListener("input", () => {
    Audio2.setVolume(volSlider.value / 100);
    if (Audio2.isMuted()) {
      Audio2.setMuted(false);
      refreshIcon();
    }
  });
}

document.addEventListener("DOMContentLoaded", initAudioControls);

let gameState = {
  playerName: "",
  playerId: "",
  roomId: "",
  role: null,
  currentRoom: "Lab",
  players: [],
  phase: "menu",
  isAlive: true,
  isDead: false,
  hostId: null,
  tasks: [],
  completedTasks: [],
  roomPlayers: {},
  taskCooldown: 0,
  killCooldown: 0,
  parasiteTeam: [],
  parasiteIds: [],
  visibleBodies: [],
  disconnectedPlayers: [],
  canSeeAllBodies: false,
  globalCompletedTasks: {},
  allPlayersTasks: {},
  deadChatMessages: [],
  isMoving: false,
  moveProgress: 0,
  activeSabotage: null,
  pendingReportBody: null,
};

const screens = {
  mainMenu: document.getElementById("main-menu"),
  lobby: document.getElementById("lobby-screen"),
  game: document.getElementById("game-screen"),
  meeting: document.getElementById("meeting-screen"),
  gameOver: document.getElementById("game-over-screen"),
};

const taskModal = document.getElementById("task-modal");
const notification = document.getElementById("notification");
let currentScreen = "mainMenu";
let taskCooldownTimer = null;
let killCooldownTimer = null;
let reactorTimerInterval = null;
let moveProgressTimer = null;
let pendingAction = null;

function resetToMainMenu() {
  pendingAction = null;
  document.getElementById("room-id-input").style.display = "none";
  document.querySelector(".player-name-input").style.display = "none";
  document.querySelector(".menu-options").style.display = "flex";
  document.getElementById("player-name").value = "";
  document.getElementById("room-id").value = "";
}
document.getElementById("create-game-btn").addEventListener("click", () => {
  pendingAction = "create";
  document.querySelector(".menu-options").style.display = "none";
  document.querySelector(".player-name-input").style.display = "block";
  document.getElementById("player-name").value = "";
  document.getElementById("player-name").focus();
});

document.getElementById("join-game-btn").addEventListener("click", () => {
  pendingAction = "join";
  document.querySelector(".menu-options").style.display = "none";
  document.querySelector(".player-name-input").style.display = "block";
  document.getElementById("player-name").value = "";
  document.getElementById("player-name").focus();
});

document.getElementById("confirm-name-btn").addEventListener("click", () => {
  const name = document.getElementById("player-name").value.trim();
  if (name.length < 2) {
    showNotification("Name must be at least 2 characters", "error");
    return;
  }
  gameState.playerName = name;
  document.querySelector(".player-name-input").style.display = "none";
  if (pendingAction === "create") {
    socket.emit("create_room", { playerName: name });
  } else if (pendingAction === "join") {
    document.getElementById("room-id-input").style.display = "block";
    document.getElementById("room-id").focus();
  }
});

document.getElementById("cancel-name-btn").addEventListener("click", () => {
  resetToMainMenu();
});

document.getElementById("join-room-btn").addEventListener("click", () => {
  const roomId = document.getElementById("room-id").value.trim().toUpperCase();
  if (roomId.length !== 6) {
    showNotification("Room ID must be 6 characters", "error");
    return;
  }
  document.getElementById("room-id-input").style.display = "none";
  socket.emit("join_room", { playerName: gameState.playerName, roomId });
});

document.getElementById("cancel-join-btn").addEventListener("click", () => {
  resetToMainMenu();
});

document.getElementById("start-game-btn").addEventListener("click", () => {
  socket.emit("start_game", { roomId: gameState.roomId });
});

document
  .getElementById("leave-lobby-btn")
  .addEventListener("click", () => { clearReconnectSession(); location.reload(); });
document
  .getElementById("back-to-menu-btn")
  .addEventListener("click", () => { clearReconnectSession(); location.reload(); });
document
  .getElementById("close-task-btn")
  .addEventListener("click", () => taskModal.classList.remove("active"));

document.getElementById("emergency-btn").addEventListener("click", () => {
  if (gameState.isAlive && gameState.phase === "gameplay") {
    socket.emit("call_emergency", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
    });
  }
});

document.getElementById("report-btn").addEventListener("click", () => {
  if (
    !gameState.isAlive ||
    gameState.role !== "human" ||
    gameState.phase !== "gameplay"
  )
    return;

  const body = gameState.pendingReportBody;
  if (body && body.bodyId) {
    console.log("Reporting body:", body.bodyId);
    socket.emit("report_body", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
      bodyId: body.bodyId,
    });
    document.getElementById("report-btn").classList.remove("pulse");
    document.getElementById("report-btn").style.display = "none";
    gameState.pendingReportBody = null;
  }
});

document.getElementById("send-chat-btn").addEventListener("click", sendChat);
document.getElementById("chat-input").addEventListener("keypress", (e) => {
  if (e.key === "Enter") sendChat();
});

document
  .getElementById("send-meeting-chat-btn")
  .addEventListener("click", sendMeetingChat);
document
  .getElementById("meeting-chat-input")
  .addEventListener("keypress", (e) => {
    if (e.key === "Enter") sendMeetingChat();
  });

document
  .getElementById("send-dead-chat-btn")
  .addEventListener("click", sendDeadChat);
document.getElementById("dead-chat-input").addEventListener("keypress", (e) => {
  if (e.key === "Enter") sendDeadChat();
});

document.querySelectorAll(".room-card").forEach((card) => {
  card.addEventListener("click", () => {
    const room = card.dataset.room;
    if (room === gameState.currentRoom) return;
    if (card.classList.contains("room-unreachable")) {
      showNotification(`${room} is not reachable from here on this map`, "error");
      return;
    }
    if (
      gameState.phase === "gameplay" &&
      gameState.isAlive &&
      !gameState.isMoving
    ) {
      socket.emit("move_to_room", {
        roomId: gameState.roomId,
        playerId: gameState.playerId,
        targetRoom: room,
      });
    }
  });
});

function renderRoomNav() {
  const map = gameState.map;
  document.querySelectorAll(".room-card").forEach((card) => {
    const room = card.dataset.room;
    if (!map || !map.adjacency || room === gameState.currentRoom) {
      card.classList.remove("room-unreachable");
      return;
    }
    const neighbors = map.adjacency[gameState.currentRoom] || [];
    card.classList.toggle("room-unreachable", !neighbors.includes(room));
  });
  renderVentControls();
  renderAbilityPanel();
}

function renderVentControls() {
  let ventBox = document.getElementById("vent-controls");
  const map = gameState.map;
  const isParasiteAlive = gameState.role === "parasite" && gameState.isAlive;
  const connections = (map && map.vents ? map.vents : []).filter(
    (v) => v.a === gameState.currentRoom || v.b === gameState.currentRoom
  );

  if (!isParasiteAlive || connections.length === 0) {
    if (ventBox) ventBox.remove();
    return;
  }

  if (!ventBox) {
    ventBox = document.createElement("div");
    ventBox.id = "vent-controls";
    ventBox.className = "vent-controls";
    const anchor = document.querySelector(".rooms-grid") || document.querySelector(".game-container");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(ventBox, anchor.nextSibling);
  }

  ventBox.innerHTML = connections
    .map((v) => {
      const dest = v.a === gameState.currentRoom ? v.b : v.a;
      return `<button class="game-btn secondary-btn small-btn vent-btn" data-dest="${dest}">\u{1F573}\uFE0F Use Vent \u2192 ${dest}</button>`;
    })
    .join("");

  ventBox.querySelectorAll(".vent-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      socket.emit("vent_move", {
        roomId: gameState.roomId,
        playerId: gameState.playerId,
        targetRoom: btn.dataset.dest,
      });
    });
  });
}

socket.on("vent_completed", (data) => {
  gameState.currentRoom = data.room;
  playSfx("moveStart");
  updateGameScreen();
  renderRoomNav();
});

socket.on("vent_disturbance", (data) => {
  showNotification(`Strange noise from the vents in ${data.room}...`, "error");
});

function showScreen(screenName) {
  currentScreen = screenName;
  Object.values(screens).forEach((screen) => screen.classList.remove("active"));
  if (screens[screenName]) screens[screenName].classList.add("active");
}

/* ---- Reconnect support (stage 3, additive) ------------------------------ */
const RECONNECT_KEY = "parasite_session_v1";

function saveReconnectSession() {
  try {
    sessionStorage.setItem(
      RECONNECT_KEY,
      JSON.stringify({ roomId: gameState.roomId, playerId: gameState.playerId, playerName: gameState.playerName })
    );
  } catch (e) { /* storage unavailable, reconnect just won't be offered */ }
}

function clearReconnectSession() {
  try { sessionStorage.removeItem(RECONNECT_KEY); } catch (e) { /* ignore */ }
}

function loadReconnectSession() {
  try {
    const raw = sessionStorage.getItem(RECONNECT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function showReconnectOverlay(show) {
  let overlay = document.getElementById("reconnect-overlay");
  if (show) {
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "reconnect-overlay";
      overlay.style.cssText =
        "position:fixed;inset:0;background:rgba(6,8,13,0.92);display:flex;align-items:center;justify-content:center;z-index:99999;color:var(--text-primary);font-size:1rem;letter-spacing:0.05em;";
      overlay.textContent = "Reconnecting to your game...";
      document.body.appendChild(overlay);
    }
  } else if (overlay) {
    overlay.remove();
  }
}

socket.on("connect", () => {
  const session = loadReconnectSession();
  if (session && session.roomId && session.playerId) {
    showReconnectOverlay(true);
    socket.emit("attempt_reconnect", { roomId: session.roomId, playerId: session.playerId });
    gameState.playerName = session.playerName || gameState.playerName;
  }
});

socket.on("reconnect_success", (data) => {
  showReconnectOverlay(false);
  gameState.roomId = data.roomId;
  gameState.playerId = data.playerId;
  gameState.hostId = data.hostId;
  gameState.players = data.players;
  gameState.phase = data.phase;
  gameState.role = data.role;
  gameState.currentRoom = data.currentRoom;
  gameState.tasks = data.tasks || [];
  gameState.completedTasks = data.completedTasks || [];
  gameState.isAlive = !!data.isAlive;
  gameState.isDead = !data.isAlive;
  gameState.activeSabotage = data.activeSabotage || null;
  gameState.parasiteIds = data.parasiteIds || [];
  gameState.variant = data.variant || null;
  if (data.map) gameState.map = data.map;
  saveReconnectSession();

  showNotification("Reconnected!", "success");

  if (data.phase === "lobby") {
    document.getElementById("display-room-id").textContent = data.roomId;
    showScreen("lobby");
    updateLobby();
  } else if (data.phase === "meeting" || data.phase === "voting") {
    showScreen("meeting");
    updateGameScreen();
  } else if (data.phase === "game_over") {
    showScreen("gameOver");
  } else {
    showScreen("game");
    updateGameScreen();
    updateTasksList();
    renderRoomNav();
  }
});

socket.on("reconnect_failed", () => {
  showReconnectOverlay(false);
  clearReconnectSession();
});

socket.on("player_reconnected", (data) => {
  gameState.players = data.players;
  showNotification(`${data.playerName} reconnected`, "success");
  updateLobby();
});

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function sendChat() {
  const input = document.getElementById("chat-input");
  const message = input.value.trim();
  if (message) {
    socket.emit("chat_message", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
      message,
    });
    input.value = "";
  }
}

function sendMeetingChat() {
  const input = document.getElementById("meeting-chat-input");
  const message = input.value.trim();
  if (message) {
    socket.emit("chat_message", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
      message,
    });
    input.value = "";
  }
}

function sendDeadChat() {
  const input = document.getElementById("dead-chat-input");
  const message = input.value.trim();
  if (message) {
    socket.emit("dead_chat_message", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
      message,
    });
    input.value = "";
  }
}

function renderCooldownRing(remaining, max, size = 34) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.max(0, Math.min(1, remaining / max)) : 0;
  const offset = c * (1 - pct);
  return `<span class="cooldown-ring" style="width:${size}px;height:${size}px;">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle class="cooldown-bg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="3"></circle>
      <circle class="cooldown-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="3"
        stroke-dasharray="${c}" stroke-dashoffset="${offset}"
        transform="rotate(-90 ${size / 2} ${size / 2})"></circle>
    </svg>
    <span class="cooldown-ring-label">${remaining}</span>
  </span>`;
}


function checkHostMigration(newHostId, prevHostId) {
  if (!newHostId || newHostId === prevHostId) return;
  const hostPlayer = (gameState.players || []).find((p) => p.id === newHostId);
  const name = hostPlayer ? hostPlayer.name : "A player";
  const banner = document.createElement("div");
  banner.className = "host-migration-banner";
  banner.textContent = `${escapeHTML(name)} is now the host`;
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 4000);
  if (newHostId === gameState.playerId) {
    showNotification("You are now the host!", "success");
  }
}

function showNotification(message, type = "info") {
  // Legacy single-slot indicator kept in sync for any older references.
  notification.textContent = message;
  notification.className = `notification ${type} show`;
  clearTimeout(notification.hideTimeout);
  notification.hideTimeout = setTimeout(
    () => notification.classList.remove("show"),
    4000,
  );

  const stack = document.getElementById("toast-stack");
  if (!stack) return;
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  stack.appendChild(toast);
  if (["error", "success"].includes(type)) {
    playSfx(type === "error" ? "error" : "notify");
  }
  const MAX_TOASTS = 4;
  while (stack.children.length > MAX_TOASTS) stack.removeChild(stack.firstChild);
  setTimeout(() => {
    toast.classList.add("toast-out");
    setTimeout(() => toast.remove(), 220);
  }, 4000);
}

function addMessageToContainer(container, data) {
  if (!container) return;
  const el = document.createElement("div");
  el.className = "chat-message";
  const tag = data.proximity
    ? `<span style="color:var(--text-secondary); font-size:0.68rem; margin-right:4px;" title="Only heard by players in ${escapeHTML(data.room || "")}">[LOCAL]</span>`
    : "";
  el.innerHTML = `${tag}<span class="msg-name">${escapeHTML(data.playerName)}:</span> <span>${escapeHTML(data.message)}</span>`;
  container.appendChild(el);
  container.scrollTop = container.scrollHeight;
}

socket.on('voting_players_updated', (data) => {
    if (gameState.phase !== 'voting' || gameState.isDead) return;
    
    const votingArea = document.getElementById('voting-area');
    votingArea.innerHTML = '';
    
    const optionsDiv = document.createElement('div');
    optionsDiv.className = 'voting-options';
    optionsDiv.id = 'voting-options';
    
    const otherPlayers = data.players.filter(p => p.id !== gameState.playerId);
    otherPlayers.forEach(p => {
        const btn = document.createElement('button');
        btn.className = 'vote-btn';
        btn.dataset.vote = p.id;
        btn.textContent = p.name;
        btn.addEventListener('click', function() {
            document.querySelectorAll('.vote-btn').forEach(b => b.classList.remove('selected'));
            this.classList.add('selected');
            socket.emit('submit_vote', {
                roomId: gameState.roomId,
                playerId: gameState.playerId,
                votedPlayerId: this.dataset.vote
            });
            document.querySelectorAll('.vote-btn').forEach(b => b.disabled = true);
        });
        optionsDiv.appendChild(btn);
    });
    
    const skipBtn = document.createElement('button');
    skipBtn.className = 'vote-btn skip';
    skipBtn.dataset.vote = 'skip';
    skipBtn.textContent = 'Skip';
    skipBtn.addEventListener('click', function() {
        document.querySelectorAll('.vote-btn').forEach(b => b.classList.remove('selected'));
        this.classList.add('selected');
        socket.emit('submit_vote', {
            roomId: gameState.roomId,
            playerId: gameState.playerId,
            votedPlayerId: 'skip'
        });
        document.querySelectorAll('.vote-btn').forEach(b => b.disabled = true);
    });
    optionsDiv.appendChild(skipBtn);
    
    votingArea.appendChild(optionsDiv);
});
socket.on('you_were_ejected', (data) => {
    gameState.isAlive = false;
    gameState.isDead = true;
    taskModal.classList.remove('active');
    showNotification(data.message, 'error');
    updateGameScreen();
    updateTasksList();
});
socket.on("connect", () => console.log("Connected"));

function populateSettingsForm(settings) {
  if (!settings) return;
  const map = {
    "setting-maxPlayers": settings.maxPlayers,
    "setting-taskCount": settings.taskCount,
    "setting-killCooldown": Math.round((settings.killCooldown || 45000) / 1000),
    "setting-meetingDuration": Math.round((settings.meetingDuration || 30000) / 1000),
    "setting-votingDuration": Math.round((settings.votingDuration || 20000) / 1000),
  };
  Object.entries(map).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el && val !== undefined) el.value = val;
  });
  const parasiteEl = document.getElementById("setting-parasiteCount");
  if (parasiteEl) parasiteEl.value = settings.parasiteCount ? String(settings.parasiteCount) : "auto";
  const anonEl = document.getElementById("setting-anonymousVoting");
  if (anonEl) anonEl.checked = settings.anonymousVoting !== false;
  const mapEl = document.getElementById("setting-mapId");
  if (mapEl && settings.mapId) mapEl.value = settings.mapId;
  const variantsEl = document.getElementById("setting-enableRoleVariants");
  if (variantsEl) variantsEl.checked = settings.enableRoleVariants !== false;
}

socket.on("room_created", (data) => {
  gameState.roomId = data.roomId;
  gameState.playerId = data.playerId;
  gameState.hostId = data.hostId;
  gameState.players = data.players;

  saveReconnectSession();
  document.getElementById("display-room-id").textContent = data.roomId;
  populateSettingsForm(data.settings);

  showScreen("lobby");
  updateLobby();
});

socket.on("room_joined", (data) => {
  gameState.roomId = data.roomId;
  gameState.playerId = data.playerId;
  gameState.hostId = data.hostId;
  gameState.players = data.players;

  saveReconnectSession();
  document.getElementById("display-room-id").textContent = data.roomId;
  populateSettingsForm(data.settings);

  showScreen("lobby");
  updateLobby();
});

socket.on("room_settings_updated", (data) => {
  populateSettingsForm(data.settings);
  showNotification("Room settings updated", "info");
});

document.getElementById("toggle-settings-btn")?.addEventListener("click", () => {
  const form = document.getElementById("room-settings-form");
  if (form) form.style.display = form.style.display === "none" ? "block" : "none";
});

document.getElementById("apply-settings-btn")?.addEventListener("click", () => {
  const parasiteVal = document.getElementById("setting-parasiteCount").value;
  socket.emit("update_room_settings", {
    roomId: gameState.roomId,
    settings: {
      maxPlayers: Number(document.getElementById("setting-maxPlayers").value),
      taskCount: Number(document.getElementById("setting-taskCount").value),
      parasiteCount: parasiteVal === "auto" ? null : Number(parasiteVal),
      killCooldown: Number(document.getElementById("setting-killCooldown").value) * 1000,
      meetingDuration: Number(document.getElementById("setting-meetingDuration").value) * 1000,
      votingDuration: Number(document.getElementById("setting-votingDuration").value) * 1000,
      anonymousVoting: document.getElementById("setting-anonymousVoting").checked,
      mapId: document.getElementById("setting-mapId").value,
      enableRoleVariants: document.getElementById("setting-enableRoleVariants").checked,
    },
  });
});

socket.on("player_joined", (data) => {
  gameState.players = data.players;
  gameState.hostId = data.hostId || gameState.hostId;
  updateLobby();
});

socket.on("player_disconnected", (data) => {
  const prevHostId = gameState.hostId;
  gameState.players = data.players;
  gameState.hostId = data.hostId || gameState.hostId;
  checkHostMigration(gameState.hostId, prevHostId);
  showNotification(`${data.playerName} disconnected`, "info");
  updateLobby();
});

socket.on("role_assigned", (data) => {
  gameState.role = data.role;
  gameState.variant = data.variant || null;
  gameState.tasks = data.tasks || [];
  gameState.parasiteTeam = data.parasiteTeam || [];
  gameState.parasiteIds = data.parasiteIds || [];
  playSfx(data.role === "parasite" ? "roleParasite" : "roleHuman");
  document.getElementById("app").classList.add("role-reveal-flash");
  document.getElementById("app").classList.toggle("role-parasite-active", data.role === "parasite");
  document.getElementById("app").classList.toggle("role-human-active", data.role === "human");
  setTimeout(() => document.getElementById("app").classList.remove("role-reveal-flash"), 700);
  const variantLabels = {
    medic: "MEDIC \u2014 you can protect one player, once, for the whole game",
    engineer: "ENGINEER \u2014 you fix sabotages twice as fast",
    detective: "DETECTIVE \u2014 you can inspect one room's recent visitors, once",
    alpha: "ALPHA PARASITE \u2014 your kill cooldown is halved",
  };
  const variantText = data.variant && variantLabels[data.variant] ? `\n${variantLabels[data.variant]}` : "";
  showNotification(
    (data.role === "parasite"
      ? `PARASITE - Team: ${data.parasiteTeam.join(", ")}`
      : "CREWMATE - Complete tasks!") + (variantText ? " | " + variantLabels[data.variant] : ""),
    data.role === "parasite" ? "error" : "success",
  );
  renderAbilityPanel();
});

function renderAbilityPanel() {
  const panel = document.getElementById("ability-panel");
  if (!panel) return;
  if (!gameState.isAlive || !gameState.variant) {
    panel.style.display = "none";
    panel.innerHTML = "";
    return;
  }

  if (gameState.variant === "medic") {
    if (gameState.medicUsed) {
      panel.style.display = "block";
      panel.innerHTML = `<div class="ability-title">Medic Ability</div><div style="font-size:0.8rem;color:var(--text-secondary);">Protection already used this game.</div>`;
      return;
    }
    const others = (gameState.players || []).filter(
      (p) => p.id !== gameState.playerId
    );
    panel.style.display = "block";
    panel.innerHTML = `<div class="ability-title">Medic \u2014 Protect a player (once per game)</div>
      <select id="medic-target-select" style="width:100%;margin-bottom:6px;padding:6px;background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:6px;color:var(--text-primary);">
        ${others.map((p) => `<option value="${p.id}">${escapeHTML(p.name)}</option>`).join("")}
      </select>
      <button class="game-btn primary-btn small-btn" id="medic-protect-btn" style="width:100%;">Protect</button>`;
    document.getElementById("medic-protect-btn")?.addEventListener("click", () => {
      const targetId = document.getElementById("medic-target-select").value;
      socket.emit("medic_protect", { roomId: gameState.roomId, playerId: gameState.playerId, targetPlayerId: targetId });
    });
  } else if (gameState.variant === "detective") {
    if (gameState.detectiveUsed) {
      panel.style.display = "block";
      panel.innerHTML = `<div class="ability-title">Detective Ability</div><div style="font-size:0.8rem;color:var(--text-secondary);">Inspection already used this game.</div>`;
      return;
    }
    const map = gameState.map;
    const rooms = map && map.adjacency ? Object.keys(map.adjacency) : ["Lab", "Reactor", "Security", "Storage", "MedBay", "Communications"];
    panel.style.display = "block";
    panel.innerHTML = `<div class="ability-title">Detective \u2014 Inspect a room's recent visitors (once per game)</div>
      <select id="detective-room-select" style="width:100%;margin-bottom:6px;padding:6px;background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:6px;color:var(--text-primary);">
        ${rooms.map((r) => `<option value="${r}">${escapeHTML(r)}</option>`).join("")}
      </select>
      <button class="game-btn primary-btn small-btn" id="detective-inspect-btn" style="width:100%;">Inspect</button>
      <div class="inspect-result-list" id="inspect-result-list"></div>`;
    document.getElementById("detective-inspect-btn")?.addEventListener("click", () => {
      const targetRoom = document.getElementById("detective-room-select").value;
      socket.emit("inspect_room", { roomId: gameState.roomId, playerId: gameState.playerId, targetRoom });
    });
  } else {
    panel.style.display = "none";
    panel.innerHTML = "";
  }
}

socket.on("medic_protect_confirmed", (data) => {
  gameState.medicUsed = true;
  showNotification(`You are protecting ${data.targetName}`, "success");
  renderAbilityPanel();
});

socket.on("medic_save", () => {
  showNotification("Someone tried to kill you but the Medic saved you!", "success");
});

socket.on("inspect_room_result", (data) => {
  gameState.detectiveUsed = true;
  const list = document.getElementById("inspect-result-list");
  if (list) {
    list.innerHTML = data.visits.length
      ? data.visits.map((v) => `<div>${escapeHTML(v.playerName)} \u2014 ${v.secondsAgo}s ago</div>`).join("")
      : "<div>No recent activity detected.</div>";
  }
  showNotification(`Inspection complete for ${data.room}`, "success");
});

socket.on("tasks_updated", (data) => {
  gameState.tasks = data.tasks || [];
  gameState.completedTasks = data.completedTasks || [];
  if (data.role) gameState.role = data.role;
  updateTasksList();
  updateGameScreen();
});

socket.on("global_tasks_update", (data) => {
  gameState.globalCompletedTasks = data.completedTasks || {};
  gameState.allPlayersTasks = data.totalTasks || {};
  updateTasksList();
});

socket.on('phase_changed', (data) => {
    console.log('Phase changed:', data.phase);
    
    gameState.phase = data.phase;
    
    if (data.phase === 'gameplay') {
        gameState._votingTimerActive = false;
        gameState._meetingTimerActive = false;
        if (data.map) gameState.map = data.map;
        
        showScreen('game');
        updateGameScreen();
        updateTasksList();
        updateEmergencyButton();
        renderRoomNav();
        document.getElementById('voting-area').style.display = 'none';
        document.getElementById('meeting-chat-messages').innerHTML = '';
        document.getElementById('game-status').textContent = 'GAMEPLAY';
        document.getElementById('game-status').style.color = 'var(--text-secondary)';
        clearReactorTimer();
        
    } else if (data.phase === 'meeting') {
        gameState._votingTimerActive = false;
        showScreen('meeting');
        
    } else if (data.phase === 'voting') {
        gameState._meetingTimerActive = false;
        showScreen('meeting');
        
    } else if (data.phase === 'results') {
        gameState._votingTimerActive = false;
        gameState._meetingTimerActive = false;
        showScreen('meeting');
    }
});

socket.on('meeting_started', (data) => {
    gameState.phase = 'meeting';
    playSfx('meetingCalled');
    showScreen('meeting');
    document.getElementById('meeting-title').textContent = data.reason === 'body_reported' ? 'Body Reported!' : 'Emergency Meeting!';
    document.getElementById('voting-area').style.display = 'none';
    document.getElementById('meeting-chat-messages').innerHTML = '';
    
    const chatInput = document.getElementById('meeting-chat-input');
    const sendBtn = document.getElementById('send-meeting-chat-btn');
    if (gameState.isDead) {
        chatInput.disabled = true;
        chatInput.placeholder = 'Dead players cannot chat...';
        sendBtn.disabled = true;
    } else {
        chatInput.disabled = false;
        chatInput.placeholder = 'Discuss your case...';
        sendBtn.disabled = false;
    }
    
    updateMeetingTimer(data.duration);
});

socket.on('voting_started', (data) => {
    console.log('VOTING STARTED:', data);
    gameState.phase = 'voting';
    playSfx('votingStarted');
    
    showScreen('meeting');
    document.getElementById('meeting-title').textContent = 'Vote to Eject';
    
    const votingArea = document.getElementById('voting-area');
    votingArea.style.display = 'block';
    votingArea.innerHTML = '';
    
    if (gameState.isDead) {
        votingArea.innerHTML = `
            <div style="text-align:center;padding:20px;color:var(--accent-danger);">
                <p>Ghosts cannot vote</p>
                <p style="color:var(--text-secondary);font-size:0.85rem;">Wait for the living to decide...</p>
            </div>
        `;
        return;
    }
    
    const optionsDiv = document.createElement('div');
    optionsDiv.className = 'voting-options';
    optionsDiv.id = 'voting-options';
    
    const otherPlayers = data.players.filter(p => p.id !== gameState.playerId);
    otherPlayers.forEach(p => {
        const btn = document.createElement('button');
        btn.className = 'vote-btn';
        btn.dataset.vote = p.id;
        btn.textContent = p.name;
        btn.addEventListener('click', function() {
            document.querySelectorAll('.vote-btn').forEach(b => b.classList.remove('selected'));
            this.classList.add('selected');
            socket.emit('submit_vote', {
                roomId: gameState.roomId,
                playerId: gameState.playerId,
                votedPlayerId: this.dataset.vote
            });
            document.querySelectorAll('.vote-btn').forEach(b => b.disabled = true);
        });
        optionsDiv.appendChild(btn);
    });
    
    const skipBtn = document.createElement('button');
    skipBtn.className = 'vote-btn skip';
    skipBtn.dataset.vote = 'skip';
    skipBtn.textContent = 'Skip';
    skipBtn.addEventListener('click', function() {
        document.querySelectorAll('.vote-btn').forEach(b => b.classList.remove('selected'));
        this.classList.add('selected');
        socket.emit('submit_vote', {
            roomId: gameState.roomId,
            playerId: gameState.playerId,
            votedPlayerId: 'skip'
        });
        document.querySelectorAll('.vote-btn').forEach(b => b.disabled = true);
    });
    optionsDiv.appendChild(skipBtn);
    
    votingArea.appendChild(optionsDiv);
    updateVotingTimer(data.duration);
});

socket.on("vote_update", (data) => {
  document.getElementById("meeting-title").textContent =
    `Voting... (${data.votedCount}/${data.totalAlive})`;
});

socket.on("move_started", (data) => {
  gameState.isMoving = true;
  gameState.moveProgress = 0;
  playSfx("moveStart");
  updateMoveProgressBar();
});
socket.on("move_progress_update", (data) => {
  gameState.moveProgress = data.progress;
  updateMoveProgressBar();
});
socket.on("move_completed", () => {
  gameState.isMoving = false;
  gameState.moveProgress = 0;
  updateMoveProgressBar();
});
socket.on("room_moved", (data) => {
  gameState.currentRoom = data.currentRoom;
  updateGameScreen();
  updateTasksList();
  renderRoomNav();
});
socket.on("player_disconnected", (data) => {
  const prevHostId2 = gameState.hostId;
  gameState.players = data.players;
  gameState.hostId = data.hostId || gameState.hostId;
  checkHostMigration(gameState.hostId, prevHostId2);

  if (!gameState.disconnectedPlayers.includes(data.playerId)) {
    gameState.disconnectedPlayers.push(data.playerId);
  }

  showNotification(`${data.playerName} disconnected`, "info");
  updateLobby();
});
socket.on("bodies_update", (data) => {
  console.log("Bodies update received:", data);

  if (data.roomPlayers) {
    gameState.roomPlayers = data.roomPlayers;
    updatePlayerLocations();
  }

  gameState.visibleBodies = data.visibleBodies || [];
  gameState.canSeeAllBodies = data.canSeeAll || false;
  updateBodyIndicators();

  const reportBtn = document.getElementById("report-btn");
  if (
    gameState.isAlive &&
    gameState.role === "human" &&
    data.unreportedInRoom &&
    data.unreportedInRoom.length > 0
  ) {
    gameState.pendingReportBody = data.unreportedInRoom[0];
    reportBtn.style.display = "inline-flex";
    reportBtn.classList.add("pulse");
  } else if (gameState.isAlive && gameState.role === "human") {
    reportBtn.style.display = "none";
    reportBtn.classList.remove("pulse");
  } else {
    reportBtn.style.display = "none";
  }
});

socket.on("body_discovered_in_room", (data) => {
  playSfx("bodyReport");
  if (gameState.role === "human" && gameState.isAlive) {
    const decayNote = typeof data.secondsUntilDecay === "number"
      ? ` (evidence fading in ~${data.secondsUntilDecay}s)`
      : "";
    showNotification(`You found a dead body! Report it!${decayNote}`, "error");
    gameState.pendingReportBody = data;
    document.getElementById("report-btn").style.display = "inline-flex";
    document.getElementById("report-btn").classList.add("pulse");
  }
});

socket.on("kill_confirmed", (data) => {
  gameState.killCooldown = data.cooldownSeconds || 45;
  gameState.killCooldownMax = gameState.killCooldown;
  playSfx("killConfirm");
  updateKillCooldownDisplay();
  showNotification(`Killed ${data.targetName}!`, "success");
});

socket.on("you_were_killed", () => {
  gameState.isAlive = false;
  gameState.isDead = true;
  showNotification("You were killed! Ghost mode.", "error");
  updateGameScreen();
  updateTasksList();
});

socket.on("dead_chat_enabled", () =>
  showNotification("Use Ghost Chat", "info"),
);
socket.on("parasite_kill_update", (data) =>
  showNotification(`${data.victimName} killed in ${data.room}`, "info"),
);

socket.on("dead_chat_message", (data) => {
  if (gameState.isDead) {
    gameState.deadChatMessages.push(data);
    updateDeadChat();
  }
});
document.addEventListener('click', function(e) {
    if (e.target && e.target.id === 'display-room-id') {
        const roomId = gameState.roomId;
        if (!roomId) return;
        
        navigator.clipboard.writeText(roomId).then(() => {
            const displayEl = document.getElementById('display-room-id');
            displayEl.textContent = 'Copied!';
            displayEl.style.color = 'var(--accent-success)';
            
            showNotification('Room ID copied to clipboard!', 'success');
            
            setTimeout(() => {
                displayEl.textContent = roomId;
                displayEl.style.color = 'var(--accent-primary)';
            }, 1500);
        }).catch(() => {
            const input = document.createElement('input');
            input.value = roomId;
            document.body.appendChild(input);
            input.select();
            document.execCommand('copy');
            document.body.removeChild(input);
            showNotification('Room ID copied!', 'success');
        });
    }
});
socket.on("sabotage_triggered", (data) => {
  gameState.activeSabotage = data.type;
  playSfx(data.type === "reactor" ? "reactorMeltdown" : "sabotageAlarm");
  if (data.type === "lights") setAppFx("fx-lights-out", true);
  if (data.type === "comms") setAppFx("fx-comms-glitch", true);
  if (data.type === "reactor") { setAppFx("fx-reactor-alarm", true); playSfx("startReactorLoop"); }
  showNotification(data.name + " sabotage!", "error");
  updateGameScreen();
});
socket.on("sabotage_cleared", () => {
  gameState.activeSabotage = null;
  setAppFx("fx-lights-out", false);
  setAppFx("fx-comms-glitch", false);
  setAppFx("fx-reactor-alarm", false);
  playSfx("stopReactorLoop");
  showNotification("Sabotage resolved", "success");
  clearSabotageEffects();
  updateGameScreen();
});
socket.on("sabotage_fixed", (data) => {
  gameState.activeSabotage = null;
  setAppFx("fx-lights-out", false);
  setAppFx("fx-comms-glitch", false);
  setAppFx("fx-reactor-alarm", false);
  playSfx("stopReactorLoop");
  showNotification(`${data.sabotageType} fixed by ${data.fixedBy}!`, "success");
  clearSabotageEffects();
  updateGameScreen();
});
socket.on(
  "lights_out",
  () =>
    (document.getElementById("game-screen").style.filter = "brightness(0.35)"),
);
socket.on(
  "lights_restored",
  () => (document.getElementById("game-screen").style.filter = ""),
);
socket.on("doors_locked", (data) => {
  playSfx("doorsLocked");
  data.rooms.forEach((r) => {
    const c = document.querySelector(`.room-card[data-room="${r}"]`);
    if (c) { c.classList.add("locked"); c.classList.add("room-locked"); }
  });
});
socket.on("doors_unlocked", () =>
  document
    .querySelectorAll(".room-card.locked")
    .forEach((c) => { c.classList.remove("locked"); c.classList.remove("room-locked"); }),
);
socket.on("comms_down", () => {
  playSfx("commsDown");
  setAppFx("fx-comms-glitch", true);
  if (!gameState.isDead) {
    document.getElementById("chat-input").disabled = true;
    document.getElementById("send-chat-btn").disabled = true;
  }
});
socket.on("comms_restored", () => {
  setAppFx("fx-comms-glitch", false);
  if (!gameState.isDead) {
    document.getElementById("chat-input").disabled = false;
    document.getElementById("send-chat-btn").disabled = false;
  }
});
socket.on("reactor_meltdown", (data) => {
  playSfx("reactorMeltdown");
  setAppFx("fx-reactor-alarm", true);
  playSfx("startReactorLoop");
  showNotification("REACTOR MELTDOWN!", "error");
  startReactorTimer(data.duration);
});
socket.on("reactor_exploded", () => {
  setAppFx("fx-reactor-alarm", false);
  playSfx("stopReactorLoop");
  showNotification("REACTOR EXPLODED!", "error");
  clearReactorTimer();
});
socket.on("reactor_stabilized", () => {
  setAppFx("fx-reactor-alarm", false);
  playSfx("stopReactorLoop");
  showNotification("Reactor stabilized!", "success");
  clearReactorTimer();
});

socket.on("fix_progress_start", (data) =>
  showNotification(`Fixing ${data.sabotageType}...`, "info"),
);
socket.on("fix_completed", (data) =>
  showNotification(`${data.sabotageType} fixed!`, "success"),
);

socket.on("chat_message", (data) => {
  const mc = document.getElementById("meeting-chat-messages");
  const gc = document.getElementById("chat-messages");
  if (mc && (gameState.phase === "meeting" || gameState.phase === "voting"))
    addMessageToContainer(mc, data);
  if (gc && gameState.phase === "gameplay") addMessageToContainer(gc, data);
});

socket.on("vote_confirmed", () => {
  playSfx("voteCast");
  const votingArea = document.getElementById("voting-area");
  if (votingArea) {
    votingArea.classList.add("vote-confirmed-pulse");
    setTimeout(() => votingArea.classList.remove("vote-confirmed-pulse"), 500);
  }
  showNotification("Vote submitted!", "success");
});
socket.on('voting_results', (data) => {
    console.log('VOTING RESULTS:', data);
    gameState.phase = 'results';
    
    gameState._votingTimerActive = false;
    
    document.getElementById('meeting-title').textContent = 'Results';
    
    let html = '<div class="results-container">';
    if (data.ejected) {
        html += `<h3 style="color: var(--accent-danger); font-size: 1.3rem;">${escapeHTML(data.ejectedName)} was ejected!</h3>`;
        html += `<p style="font-size: 1rem;">They were ${data.wasParasite ? 'a Parasite!' : 'innocent'}</p>`;
    } else if (data.tie) {
        html += '<h3 style="color: var(--accent-warning); font-size: 1.3rem;">Tie!</h3>';
        html += '<p>No one was ejected</p>';
    } else {
        html += '<h3 style="font-size: 1.3rem;">No one was ejected</h3>';
        html += '<p>Not enough votes or everyone skipped</p>';
    }
    html += '</div>';

    if (data.votes) {
        const rows = Object.entries(data.votes)
            .sort((a, b) => b[1] - a[1])
            .map(([pid, count]) => {
                const p = (gameState.players || []).find((pl) => pl.id === pid);
                return `<div class="timeline-item"><span>${escapeHTML(p ? p.name : "Unknown")}</span><span style="margin-left:auto;color:var(--accent-warning);font-weight:700;">${count} vote${count === 1 ? "" : "s"}</span></div>`;
            })
            .join("");
        if (rows) {
            html += `<div class="timeline-list"><div style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:6px;">VOTE BREAKDOWN</div>${rows}</div>`;
        }
    }

    document.getElementById('voting-area').innerHTML = html;
    document.getElementById('voting-area').style.display = 'block';
});

socket.on('game_over', (data) => {
    gameState.phase = 'game_over';
    showScreen('gameOver');
    if (taskCooldownTimer) clearInterval(taskCooldownTimer);
    if (killCooldownTimer) clearInterval(killCooldownTimer);
    clearReactorTimer();
    setAppFx("fx-lights-out", false);
    setAppFx("fx-comms-glitch", false);
    setAppFx("fx-reactor-alarm", false);
    playSfx("stopReactorLoop");
    
    const isHumanWin = data.winner === 'humans';
    playSfx(isHumanWin ? 'victory' : 'defeat');
    clearReconnectSession();
    const disconnectedList = data.disconnectedPlayers || [];
    
    document.getElementById('game-over-winner').innerHTML = `
        <h2 style="color: ${isHumanWin ? 'var(--accent-success)' : 'var(--accent-parasite)'}; font-size: 2.5rem; margin-bottom: 12px;">
            ${isHumanWin ? 'HUMANS WIN' : 'PARASITES WIN'}
        </h2>
        <p style="color: var(--text-secondary); font-size: 1.1rem;">${escapeHTML(data.reason)}</p>
    `;
    
    document.getElementById('game-over-players').innerHTML = data.players.map((p, idx) => {
        const isDisconnected = disconnectedList.includes(p.id);
        const roleColor = p.role === 'parasite' ? 'var(--accent-parasite)' : 'var(--accent-success)';
        const statusColor = p.alive ? 'var(--accent-success)' : 'var(--accent-danger)';
        const playerName = escapeHTML(p.name || "Unknown");
        const playerRole = escapeHTML(p.role || "unknown");
        
        return `
            <div class="player-slot endgame-reveal-card" style="animation-delay: ${idx * 0.08}s">
                <div class="player-avatar">${playerName.charAt(0).toUpperCase() || "?"}</div>
                <div class="player-name">
                    ${playerName}
                    ${isDisconnected ? '<span class="disconnected-tag">DISCONNECTED</span>' : ''}
                </div>
                <div class="player-role" style="color: ${roleColor}; font-weight: 600;">
                    ${playerRole.toUpperCase()}
                </div>
                <div class="player-status" style="color: ${statusColor}; font-weight: 600;">
                    ${p.alive ? 'ALIVE' : 'DEAD'}
                </div>
            </div>
        `;
    }).join('');

    const timeline = data.timeline || [];
    const timelineEl = document.getElementById('game-over-timeline');
    if (timelineEl) {
        if (timeline.length) {
            const icons = { start: '\u25b6', kill: '\ud83d\udd2a', report: '\u26a0', meeting: '\ud83d\udce3', vote: '\ud83d\uddf3', sabotage: '\u26a1', task: '\u2705' };
            timelineEl.innerHTML = `<div class="timeline-list">
                <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:8px;">GAME TIMELINE</div>
                ${timeline.map((ev) => `
                    <div class="timeline-item">
                        <span class="t-time">${String(Math.floor(ev.t / 60)).padStart(2, '0')}:${String(ev.t % 60).padStart(2, '0')}</span>
                        <span>${icons[ev.type] || '\u2022'} ${escapeHTML(ev.text)}</span>
                    </div>`).join('')}
            </div>`;
        } else {
            timelineEl.innerHTML = '';
        }
    }
});

socket.on("error", (data) => {
  showNotification(data.message, "error");

  if (
    data.message &&
    (data.message.includes("Room not found") ||
      data.message.includes("Room is full") ||
      data.message.includes("Game already started"))
  ) {
    setTimeout(() => {
      resetToMainMenu();
    }, 1500);
  }
});

function updateLobby() {
  const displayEl = document.getElementById("display-room-id");
  if (displayEl && displayEl.textContent === "------") {
    displayEl.textContent = gameState.roomId || "------";
  }

  document.getElementById("players-list").innerHTML = gameState.players
    .map((p) => {
      const isHost = p.id === gameState.hostId;
      const isYou = p.id === gameState.playerId;
      const playerName = escapeHTML(p.name || "Unknown");
      return `
            <div class="player-slot">
                <div class="player-avatar">${playerName.charAt(0).toUpperCase() || "?"}</div>
                <div class="player-name">${playerName}</div>
                ${isHost ? '<span class="host-badge">HOST</span>' : ""}
                ${isYou ? '<span style="color: var(--accent-primary); margin-left: 8px; font-size: 0.85rem;">(You)</span>' : ""}
            </div>
        `;
    })
    .join("");

  const startBtn = document.getElementById("start-game-btn");
  const isHost = gameState.playerId === gameState.hostId;
  const settingsPanel = document.getElementById("room-settings-panel");
  if (settingsPanel) settingsPanel.style.display = isHost ? "block" : "none";
  startBtn.style.display = isHost ? "inline-flex" : "none";
  startBtn.disabled = gameState.players.length < 4;
  startBtn.textContent =
    gameState.players.length < 4
      ? `Need ${4 - gameState.players.length} more`
      : "Start Game";
}

function updateGameScreen() {
  document.getElementById("player-name-display").textContent =
    gameState.playerName;
  const badge = document.getElementById("role-badge");
  const dp = document.getElementById("dead-chat-panel");
  const sp = document.getElementById("sabotage-panel");
  const ci = document.getElementById("chat-input");
  const sb = document.getElementById("send-chat-btn");

  if (gameState.isDead) {
    badge.textContent = "GHOST";
    badge.className = "player-role-badge ghost";
    sp.style.display = "none";
    dp.style.display = "block";
    ci.disabled = true;
    sb.disabled = true;
    ci.placeholder = "Dead cannot chat...";
  } else if (gameState.role === "parasite") {
    badge.textContent = "PARASITE";
    badge.className = "player-role-badge parasite";
    sp.style.display = "block";
    dp.style.display = "none";
    ci.disabled = gameState.activeSabotage === "comms";
    sb.disabled = gameState.activeSabotage === "comms";
    ci.placeholder =
      gameState.activeSabotage === "comms"
        ? "Comms down..."
        : "Type message...";
    updateSabotageButtons();
    const others = gameState.parasiteTeam.filter(
      (n) => n !== gameState.playerName,
    );
    if (others.length)
      document.getElementById("player-name-display").innerHTML =
        `${escapeHTML(gameState.playerName)} <span style="font-size:0.8rem;color:var(--accent-parasite);">(Team: ${others.map(escapeHTML).join(", ")})</span>`;
  } else if (gameState.role === "human") {
    badge.textContent = "CREWMATE";
    badge.className = "player-role-badge human";
    dp.style.display = "none";
    ci.disabled = gameState.activeSabotage === "comms";
    sb.disabled = gameState.activeSabotage === "comms";
    ci.placeholder =
      gameState.activeSabotage === "comms"
        ? "Comms down..."
        : "Type message...";
    if (gameState.activeSabotage) {
      sp.style.display = "block";
      updateFixButton();
    } else sp.style.display = "none";
  }

  updatePlayerLocations();
  updateEmergencyButton();
  document.querySelectorAll(".room-card").forEach((c) => {
    c.classList.remove("current-room");
    if (c.dataset.room === gameState.currentRoom)
      c.classList.add("current-room");
  });
}

function updatePlayerLocations() {
  const rooms = [
    "Lab",
    "Reactor",
    "Security",
    "Storage",
    "MedBay",
    "Communications",
  ];

  rooms.forEach((room) => {
    const container = document.getElementById(`room-players-${room}`);
    if (!container) return;

    const playersInRoom = gameState.roomPlayers[room] || [];

    if (room === gameState.currentRoom || gameState.isDead) {
      if (playersInRoom.length > 0) {
        container.style.color = "";
        container.innerHTML = playersInRoom
          .map((p) => {
            const isMe = p.id === gameState.playerId;

            if (p.isDead || p.isAlive === false) {
              return `<span style="color:var(--accent-danger);text-decoration:line-through;${isMe ? "font-weight:600;" : ""}">${escapeHTML(p.name)} [DEAD]</span>`;
            }
            return `<span style="${isMe ? "color:var(--accent-primary);font-weight:600;" : ""}">${escapeHTML(p.name)}</span>`;
          })
          .join(", ");
      } else {
        container.textContent = "Empty";
        container.style.color = "";
      }
    } else {
      container.textContent = "Empty";
      container.style.color = "";
    }
  });
}

function updateTasksList() {
  const list = document.getElementById("tasks-list");
  if (!list) return;
  list.innerHTML = "";
  if (gameState.isDead) {
    list.innerHTML =
      '<div class="task-item" style="color:var(--accent-danger);">Dead - no tasks</div>';
    return;
  }
  if (gameState.role === "parasite") {
    list.innerHTML =
      '<div class="task-item" style="color:var(--accent-parasite);border:1px solid var(--accent-parasite);">Parasite - Fake tasks only</div>';
    gameState.tasks.forEach((t) => {
      const e = document.createElement("div");
      e.className = "task-item completed";
      e.style.opacity = "0.5";
      e.innerHTML = `- ${escapeHTML(t.name)} @ ${escapeHTML(t.room)}`;
      list.appendChild(e);
    });
    return;
  }
  const total = gameState.tasks.length,
    done = gameState.completedTasks.length;
  const prog = document.createElement("div");
  prog.className = "task-item";
  prog.style.cssText =
    "background:rgba(63,185,80,0.08);border:1px solid rgba(63,185,80,0.3);margin-bottom:10px;";
  prog.innerHTML = `<div style="display:flex;justify-content:space-between;"><span>Your Progress</span><span style="color:var(--accent-success);font-weight:700;">${done}/${total}</span></div><div class="task-progress-bar"><div class="task-progress-fill" style="width:${total ? (done / total) * 100 : 0}%;"></div></div>`;
  list.appendChild(prog);
  if (gameState.taskCooldown > 0) {
    const cd = document.createElement("div");
    cd.className = "task-item";
    cd.style.cssText =
      "color:var(--accent-warning);display:flex;align-items:center;gap:8px;";
    cd.innerHTML = `${renderCooldownRing(gameState.taskCooldown, 3, 28)} <span>Cooldown</span>`;
    list.appendChild(cd);
  }
  gameState.tasks.forEach((task) => {
    const isDone = gameState.completedTasks.includes(task.id);
    const el = document.createElement("div");
    el.className = `task-item ${isDone ? "completed" : ""}`;
    el.innerHTML = `<span class="task-check">${isDone ? "DONE" : "TODO"}</span> ${escapeHTML(task.name)} <span style="font-size:0.75rem;color:var(--text-secondary);">@ ${escapeHTML(task.room)}</span>`;
    if (!isDone && gameState.taskCooldown <= 0) {
      el.style.cursor = "pointer";
      el.addEventListener("click", () => openTaskModal(task));
    } else if (!isDone) {
      el.style.opacity = "0.6";
      el.style.cursor = "not-allowed";
    }
    list.appendChild(el);
  });
}
document.getElementById("how-to-play-btn").addEventListener("click", () => {
  document.getElementById("help-modal").classList.add("active");
});

document.getElementById("close-help-btn").addEventListener("click", () => {
  document.getElementById("help-modal").classList.remove("active");
});
function openTaskModal(task) {
  if (gameState.taskCooldown > 0) {
    showNotification("Cooldown!", "error");
    return;
  }
  if (gameState.role !== "human") {
    showNotification("Only crewmates!", "error");
    return;
  }

  const taskName = escapeHTML(task.name);
  const taskRoom = escapeHTML(task.room);
  const currentRoom = escapeHTML(gameState.currentRoom);
  document.getElementById("task-title").textContent = task.name;
  const isCorrectRoom = task.room === gameState.currentRoom;
  const canStart =
    isCorrectRoom && gameState.isAlive && gameState.taskCooldown <= 0;

  document.getElementById("task-content").innerHTML = `
        <div class="task-minigame" data-flavor="${escapeHTML(task.minigame || "")}">
            <p style="margin-bottom:8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;"><circle cx="12" cy="10" r="3"/><path d="M12 21.7C17.3 17 20 13 20 10a8 8 0 1 0-16 0c0 3 2.7 7 8 11.7z"/></svg> Required: <strong>${taskRoom}</strong></p>
            <p style="margin-bottom:8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;"><circle cx="12" cy="10" r="3"/><path d="M12 21.7C17.3 17 20 13 20 10a8 8 0 1 0-16 0c0 3 2.7 7 8 11.7z"/></svg> Current: <strong>${currentRoom}</strong></p>
            ${!isCorrectRoom ? '<p style="color:var(--accent-danger);margin-bottom:12px;">Move to ' + taskRoom + " first!</p>" : ""}
            
            <div id="task-minigame-interactive" style="display:none; margin: 12px 0;"></div>

            <div id="task-progress-container" style="display:none; margin: 15px 0;">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                    <span style="font-size:0.85rem;">Working...</span>
                    <span id="task-progress-text" style="font-size:0.85rem;color:var(--accent-primary);">0%</span>
                </div>
                <div class="task-progress-bar">
                    <div id="task-progress-fill" class="task-progress-fill" style="width:0%;"></div>
                </div>
                <p style="color:var(--accent-warning);font-size:0.8rem;margin-top:8px;display:flex;align-items:center;gap:6px;justify-content:center;">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
        <line x1="12" y1="9" x2="12" y2="13"/>
        <line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
    Stay in this room until done!
</p>
            </div>
            
            <button class="game-btn primary-btn" id="start-task-btn" ${!canStart ? "disabled" : ""}>
                ${canStart ? "▶ Start Task" : "Cannot Start"}
            </button>
        </div>
    `;
  taskModal.classList.add("active");

  if (canStart) {
    document.getElementById("start-task-btn").addEventListener(
      "click",
      () => {
        document.getElementById("start-task-btn").style.display = "none";
        document.getElementById("task-progress-container").style.display =
          "block";

        socket.emit("start_task", {
          roomId: gameState.roomId,
          playerId: gameState.playerId,
          taskId: task.id,
        });

        launchMinigame(task);
      },
      { once: true },
    );
  }
}

/* ---- Interactive task minigames (stage 3) -------------------------------
   These give the player something real to do; success calls
   submit_task_early to finish immediately. The server-side timer keeps
   running underneath as a safety net if the player never interacts. */
function launchMinigame(task) {
  const box = document.getElementById("task-minigame-interactive");
  if (!box) return;
  box.style.display = "block";

  const submitEarly = () => {
    socket.emit("submit_task_early", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
      taskId: task.id,
    });
  };

  const type = task.minigame;
  if (type === "wires") renderWiresGame(box, submitEarly);
  else if (type === "memory") renderMemoryGame(box, submitEarly);
  else if (type === "code") renderCodeGame(box, submitEarly);
  else renderHoldGame(box, submitEarly);
}

function renderWiresGame(box, onSuccess) {
  const colors = ["#f85149", "#3fb950", "#58a6ff", "#d29a1d"];
  const shuffledRight = [...colors].sort(() => Math.random() - 0.5);
  let selectedLeft = null;
  let matched = 0;

  box.innerHTML = `<div style="text-align:center;font-size:0.78rem;color:var(--text-secondary);margin-bottom:6px;">Connect matching wires</div>
    <div class="minigame-wires">
      <div class="wire-col">${colors.map((c, i) => `<div class="wire-node" data-side="left" data-color="${c}" style="background:${c};" data-i="${i}"></div>`).join("")}</div>
      <div class="wire-col">${shuffledRight.map((c, i) => `<div class="wire-node" data-side="right" data-color="${c}" style="background:${c};" data-i="${i}"></div>`).join("")}</div>
    </div>`;

  box.querySelectorAll(".wire-node").forEach((node) => {
    node.addEventListener("click", () => {
      if (node.classList.contains("matched")) return;
      if (node.dataset.side === "left") {
        box.querySelectorAll('[data-side="left"]').forEach((n) => n.classList.remove("selected"));
        node.classList.add("selected");
        selectedLeft = node;
      } else if (selectedLeft) {
        if (selectedLeft.dataset.color === node.dataset.color) {
          selectedLeft.classList.add("matched");
          node.classList.add("matched");
          selectedLeft.classList.remove("selected");
          matched++;
          playSfx("click");
          if (matched === colors.length) {
            playSfx("taskComplete");
            setTimeout(onSuccess, 300);
          }
        } else {
          playSfx("error");
          selectedLeft.classList.remove("selected");
        }
        selectedLeft = null;
      }
    });
  });
}

function renderMemoryGame(box, onSuccess) {
  const sequenceLength = 4;
  const sequence = Array.from({ length: sequenceLength }, () => Math.floor(Math.random() * 9));
  let playerIndex = 0;
  let showing = true;

  box.innerHTML = `<div style="text-align:center;font-size:0.78rem;color:var(--text-secondary);margin-bottom:6px;">Watch, then repeat the pattern</div>
    <div class="minigame-memory">${Array.from({ length: 9 }, (_, i) => `<div class="memory-tile" data-i="${i}"></div>`).join("")}</div>`;

  const tiles = box.querySelectorAll(".memory-tile");
  const playSequence = () => {
    showing = true;
    sequence.forEach((tileIdx, step) => {
      setTimeout(() => {
        tiles[tileIdx].classList.add("lit");
        setTimeout(() => tiles[tileIdx].classList.remove("lit"), 350);
        if (step === sequence.length - 1) setTimeout(() => { showing = false; }, 400);
      }, step * 550);
    });
  };
  playSequence();

  tiles.forEach((tile) => {
    tile.addEventListener("click", () => {
      if (showing) return;
      const i = Number(tile.dataset.i);
      if (i === sequence[playerIndex]) {
        tile.classList.add("lit");
        setTimeout(() => tile.classList.remove("lit"), 200);
        playSfx("click");
        playerIndex++;
        if (playerIndex === sequence.length) {
          playSfx("taskComplete");
          setTimeout(onSuccess, 300);
        }
      } else {
        tile.classList.add("wrong");
        playSfx("error");
        setTimeout(() => tile.classList.remove("wrong"), 300);
        playerIndex = 0;
        showing = true;
        setTimeout(playSequence, 500);
      }
    });
  });
}

function renderCodeGame(box, onSuccess) {
  const code = String(Math.floor(1000 + Math.random() * 9000));
  box.innerHTML = `<div class="minigame-code">
      <div style="font-size:0.78rem;color:var(--text-secondary);">Enter the code shown</div>
      <div class="code-display">${code}</div>
      <input type="text" inputmode="numeric" maxlength="4" placeholder="----" id="code-input" />
      <button class="game-btn primary-btn small-btn" id="code-submit-btn">Confirm</button>
    </div>`;
  const input = document.getElementById("code-input");
  const submit = () => {
    if (input.value.trim() === code) {
      playSfx("taskComplete");
      setTimeout(onSuccess, 200);
    } else {
      playSfx("error");
      input.value = "";
      input.style.borderColor = "var(--accent-danger)";
      setTimeout(() => { input.style.borderColor = ""; }, 400);
    }
  };
  document.getElementById("code-submit-btn").addEventListener("click", submit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
}

function renderHoldGame(box, onSuccess) {
  box.innerHTML = `<div class="minigame-hold">
      <div style="font-size:0.78rem;color:var(--text-secondary);">Hold to charge</div>
      <button class="hold-btn" id="hold-charge-btn" type="button">HOLD</button>
    </div>`;
  const btn = document.getElementById("hold-charge-btn");
  let holdTimer = null;
  let progress = 0;
  const start = () => {
    btn.classList.add("holding");
    holdTimer = setInterval(() => {
      progress += 4;
      if (progress >= 100) {
        clearInterval(holdTimer);
        playSfx("taskComplete");
        setTimeout(onSuccess, 150);
      }
    }, 80);
  };
  const stop = () => {
    btn.classList.remove("holding");
    clearInterval(holdTimer);
    progress = Math.max(0, progress - 20);
  };
  btn.addEventListener("mousedown", start);
  btn.addEventListener("touchstart", (e) => { e.preventDefault(); start(); }, { passive: false });
  ["mouseup", "mouseleave", "touchend"].forEach((evt) => btn.addEventListener(evt, stop));
}

socket.on("task_started", (data) => {
  gameState.currentTask = data.taskId;
});

socket.on("task_progress", (data) => {
  const fill = document.getElementById("task-progress-fill");
  const text = document.getElementById("task-progress-text");
  if (fill) fill.style.width = data.progress + "%";
  if (text) text.textContent = data.progress + "%";
});

socket.on("task_interrupted", (data) => {
  playSfx("taskFail");
  showNotification("Task interrupted! " + data.reason, "error");
  taskModal.classList.remove("active");
});

socket.on("task_completed", (data) => {
  if (!gameState.completedTasks.includes(data.taskId)) {
    gameState.completedTasks.push(data.taskId);
  }
  playSfx("taskComplete");
  gameState.taskCooldown = 3;
  gameState.currentTask = null;
  updateTaskCooldownDisplay();
  updateTasksList();
  taskModal.classList.remove("active");
  showNotification("Task completed: " + (data.taskName || ""), "success");
});

socket.on("player_doing_task", (data) => {
  if (data.playerId !== gameState.playerId) {
    showNotification(
      `${data.playerName} is working on a task in ${data.room}`,
      "info",
    );
  }
});

function updateSabotageButtons() {
  const c = document.getElementById("sabotage-buttons");
  if (!c) return;
  c.innerHTML = `<button class="sabotage-btn kill-btn" id="kill-btn" ${gameState.killCooldown > 0 ? "disabled" : ""}>${gameState.killCooldown > 0 ? renderCooldownRing(gameState.killCooldown, gameState.killCooldownMax || 45, 26) + " Kill" : "Kill"}</button>`;
  ["lights", "reactor", "doors", "comms"].forEach((t) => {
    c.innerHTML += `<button class="sabotage-btn" data-sabotage="${t}">${t.charAt(0).toUpperCase() + t.slice(1)}</button>`;
  });
  document.getElementById("kill-btn")?.addEventListener("click", () => {
    const targets = (gameState.roomPlayers[gameState.currentRoom] || []).filter(
      (p) =>
        !p.isDead &&
        p.id !== gameState.playerId &&
        !gameState.parasiteIds.includes(p.id),
    );
    if (!targets.length) {
      showNotification("No targets", "error");
      return;
    }
    document.getElementById("task-title").textContent = "Kill Target";
    document.getElementById("task-content").innerHTML = targets
      .map(
        (p) =>
          `<button class="game-btn danger-btn kill-target-btn" data-target="${escapeHTML(p.id)}">${escapeHTML(p.name)}</button>`,
      )
      .join("");
    taskModal.classList.add("active");
    document.querySelectorAll(".kill-target-btn").forEach((b) =>
      b.addEventListener("click", () => {
        socket.emit("kill_player", {
          roomId: gameState.roomId,
          playerId: gameState.playerId,
          targetPlayerId: b.dataset.target,
        });
        taskModal.classList.remove("active");
      }),
    );
  });
  document.querySelectorAll(".sabotage-btn[data-sabotage]").forEach((b) =>
    b.addEventListener("click", () =>
      socket.emit("trigger_sabotage", {
        roomId: gameState.roomId,
        playerId: gameState.playerId,
        sabotageType: b.dataset.sabotage,
      }),
    ),
  );
}

function updateFixButton() {
  const c = document.getElementById("sabotage-buttons");
  const s = gameState.activeSabotage;
  if (!s || !c) return;
  const locs = {
    lights: "Lab",
    reactor: "Reactor",
    doors: "Security",
    comms: "Communications",
  };
  const canFix = gameState.currentRoom === locs[s];
  c.innerHTML = `<div class="task-item" style="color:var(--accent-danger);">Active: ${escapeHTML(s.toUpperCase())}</div><div class="task-item">Fix at: ${escapeHTML(locs[s])}</div><button class="game-btn danger-btn" id="fix-btn" ${!canFix ? "disabled" : ""}>${canFix ? "Fix " + escapeHTML(s) : "Go to " + escapeHTML(locs[s])}</button>`;
  document.getElementById("fix-btn")?.addEventListener("click", () =>
    socket.emit("fix_sabotage", {
      roomId: gameState.roomId,
      playerId: gameState.playerId,
      sabotageType: s,
    }),
  );
}

function updateBodyIndicators() {
  document.querySelectorAll(".room-card").forEach((card) => {
    const existing = card.querySelector(".body-indicator");
    if (existing) existing.remove();
    const bodies = gameState.visibleBodies.filter(
      (b) => b.room === card.dataset.room,
    );
    if (bodies.length) {
      const ind = document.createElement("div");
      ind.className = "body-indicator";
      if (bodies.some((b) => b.reported))
        ind.style.background = "rgba(248,181,73,0.7)";
      ind.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg> ${bodies.length}`;
      card.appendChild(ind);
    }
  });
}

function updateDeadChat() {
  const c = document.getElementById("dead-chat-messages");
  if (!c) return;
  c.innerHTML = gameState.deadChatMessages
    .map(
      (m) =>
        `<div class="chat-message"><span class="msg-name" style="color:var(--accent-danger);">${escapeHTML(m.playerName)}:</span> ${escapeHTML(m.message)}</div>`,
    )
    .join("");
  c.scrollTop = c.scrollHeight;
}

function updateEmergencyButton() {
  const btn = document.getElementById("emergency-btn");
  btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg> Meeting`;
  btn.disabled = !gameState.isAlive;
}

function updateVotingOptions(players) {
  document.getElementById("voting-options").innerHTML =
    players
      .filter((p) => p.id !== gameState.playerId)
      .map(
        (p) =>
          `<button class="vote-btn" data-vote="${escapeHTML(p.id)}">${escapeHTML(p.name)}</button>`,
      )
      .join("") +
    '<button class="vote-btn skip" data-vote="skip">Skip</button>';
  document.querySelectorAll(".vote-btn").forEach((b) =>
    b.addEventListener("click", function () {
      document
        .querySelectorAll(".vote-btn")
        .forEach((x) => x.classList.remove("selected"));
      this.classList.add("selected");
      socket.emit("submit_vote", {
        roomId: gameState.roomId,
        playerId: gameState.playerId,
        votedPlayerId: this.dataset.vote,
      });
      document
        .querySelectorAll(".vote-btn")
        .forEach((x) => (x.disabled = true));
    }),
  );
}

function updateMoveProgressBar() {
  const bar = document.getElementById("move-progress-bar");
  if (!bar) return;
  bar.style.display = gameState.isMoving ? "block" : "none";
  if (gameState.isMoving)
    bar.querySelector(".move-progress-fill").style.width =
      gameState.moveProgress + "%";
}

function updateTaskCooldownDisplay() {
  if (taskCooldownTimer) clearInterval(taskCooldownTimer);
  taskCooldownTimer = setInterval(() => {
    if (gameState.taskCooldown > 0) {
      gameState.taskCooldown--;
      updateTasksList();
    } else {
      clearInterval(taskCooldownTimer);
      taskCooldownTimer = null;
      updateTasksList();
    }
  }, 1000);
}

function updateKillCooldownDisplay() {
  if (killCooldownTimer) clearInterval(killCooldownTimer);
  killCooldownTimer = setInterval(() => {
    if (gameState.killCooldown > 0) {
      gameState.killCooldown--;
      if (gameState.role === "parasite") updateSabotageButtons();
    } else {
      clearInterval(killCooldownTimer);
      killCooldownTimer = null;
      if (gameState.role === "parasite") updateSabotageButtons();
    }
  }, 1000);
}

function updateMeetingTimer(duration) {
    let timeLeft = Math.floor(duration / 1000);
    const title = document.getElementById('meeting-title');
    
    const interval = setInterval(() => {
        if (gameState.phase !== 'meeting') {
            clearInterval(interval);
            return;
        }
        
        timeLeft--;
        if (timeLeft > 0) {
            title.textContent = `Discussion: ${timeLeft}s`;
        } else {
            clearInterval(interval);
        }
    }, 1000);
}

function updateVotingTimer(duration) {
    let timeLeft = Math.floor(duration / 1000);
    const title = document.getElementById('meeting-title');
    

    gameState._votingTimerActive = true;
    
    const interval = setInterval(() => {
        if (gameState.phase !== 'voting' || !gameState._votingTimerActive) {
            clearInterval(interval);
            return;
        }
        
        timeLeft--;
        if (timeLeft > 0) {
            title.textContent = `Voting: ${timeLeft}s`;
        } else {
            clearInterval(interval);
            gameState._votingTimerActive = false;
        }
    }, 1000);
}

function startReactorTimer(dur) {
  clearReactorTimer();
  let left = Math.floor(dur / 1000);
  const st = document.getElementById("game-status");
  reactorTimerInterval = setInterval(() => {
    left--;
    if (left <= 0 || gameState.phase !== "gameplay") {
      clearReactorTimer();
      return;
    }
    if (st) {
      st.innerHTML = `REACTOR: ${left}s`;
      st.style.color = "var(--accent-danger)";
    }
  }, 1000);
}

function clearReactorTimer() {
  if (reactorTimerInterval) {
    clearInterval(reactorTimerInterval);
    reactorTimerInterval = null;
  }
  const st = document.getElementById("game-status");
  if (st && gameState.phase === "gameplay") {
    st.textContent = "GAMEPLAY";
    st.style.color = "var(--text-secondary)";
  }
}

function clearSabotageEffects() {
  document.getElementById("game-screen").style.filter = "";
  document
    .querySelectorAll(".room-card.locked")
    .forEach((c) => c.classList.remove("locked"));
  if (!gameState.isDead) {
    document.getElementById("chat-input").disabled = false;
    document.getElementById("send-chat-btn").disabled = false;
  }
}

showScreen("mainMenu");
console.log("Parasite client ready");
