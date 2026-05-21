const socket = io();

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
  .addEventListener("click", () => location.reload());
document
  .getElementById("back-to-menu-btn")
  .addEventListener("click", () => location.reload());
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

function showScreen(screenName) {
  currentScreen = screenName;
  Object.values(screens).forEach((screen) => screen.classList.remove("active"));
  if (screens[screenName]) screens[screenName].classList.add("active");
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

function showNotification(message, type = "info") {
  notification.textContent = message;
  notification.className = `notification ${type} show`;
  clearTimeout(notification.hideTimeout);
  notification.hideTimeout = setTimeout(
    () => notification.classList.remove("show"),
    4000,
  );
}

function addMessageToContainer(container, data) {
  if (!container) return;
  const el = document.createElement("div");
  el.className = "chat-message";
  el.innerHTML = `<span class="msg-name">${data.playerName}:</span> <span>${data.message}</span>`;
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

socket.on("room_created", (data) => {
  gameState.roomId = data.roomId;
  gameState.playerId = data.playerId;
  gameState.hostId = data.hostId;
  gameState.players = data.players;

  document.getElementById("display-room-id").textContent = data.roomId;

  showScreen("lobby");
  updateLobby();
});

socket.on("room_joined", (data) => {
  gameState.roomId = data.roomId;
  gameState.playerId = data.playerId;
  gameState.hostId = data.hostId;
  gameState.players = data.players;

  document.getElementById("display-room-id").textContent = data.roomId;

  showScreen("lobby");
  updateLobby();
});

socket.on("player_joined", (data) => {
  gameState.players = data.players;
  gameState.hostId = data.hostId || gameState.hostId;
  updateLobby();
});

socket.on("player_disconnected", (data) => {
  gameState.players = data.players;
  gameState.hostId = data.hostId || gameState.hostId;
  showNotification(`${data.playerName} disconnected`, "info");
  updateLobby();
});

socket.on("role_assigned", (data) => {
  gameState.role = data.role;
  gameState.tasks = data.tasks || [];
  gameState.parasiteTeam = data.parasiteTeam || [];
  gameState.parasiteIds = data.parasiteIds || [];
  showNotification(
    data.role === "parasite"
      ? `PARASITE - Team: ${data.parasiteTeam.join(", ")}`
      : "CREWMATE - Complete tasks!",
    data.role === "parasite" ? "error" : "success",
  );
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
        
        showScreen('game');
        updateGameScreen();
        updateTasksList();
        updateEmergencyButton();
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
});
socket.on("player_disconnected", (data) => {
  gameState.players = data.players;
  gameState.hostId = data.hostId || gameState.hostId;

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
  if (gameState.role === "human" && gameState.isAlive) {
    showNotification("You found a dead body! Report it!", "error");
    gameState.pendingReportBody = data;
    document.getElementById("report-btn").style.display = "inline-flex";
    document.getElementById("report-btn").classList.add("pulse");
  }
});

socket.on("task_completed", (data) => {
  if (!gameState.completedTasks.includes(data.taskId))
    gameState.completedTasks.push(data.taskId);
  gameState.taskCooldown = 3;
  updateTaskCooldownDisplay();
  updateTasksList();
  showNotification("Task completed!", "success");
});

socket.on("kill_confirmed", (data) => {
  gameState.killCooldown = 45;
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
  showNotification(data.name + " sabotage!", "error");
  updateGameScreen();
});
socket.on("sabotage_cleared", () => {
  gameState.activeSabotage = null;
  showNotification("Sabotage resolved", "success");
  clearSabotageEffects();
  updateGameScreen();
});
socket.on("sabotage_fixed", (data) => {
  gameState.activeSabotage = null;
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
  data.rooms.forEach((r) => {
    const c = document.querySelector(`.room-card[data-room="${r}"]`);
    if (c) c.classList.add("locked");
  });
});
socket.on("doors_unlocked", () =>
  document
    .querySelectorAll(".room-card.locked")
    .forEach((c) => c.classList.remove("locked")),
);
socket.on("comms_down", () => {
  if (!gameState.isDead) {
    document.getElementById("chat-input").disabled = true;
    document.getElementById("send-chat-btn").disabled = true;
  }
});
socket.on("comms_restored", () => {
  if (!gameState.isDead) {
    document.getElementById("chat-input").disabled = false;
    document.getElementById("send-chat-btn").disabled = false;
  }
});
socket.on("reactor_meltdown", (data) => {
  showNotification("REACTOR MELTDOWN!", "error");
  startReactorTimer(data.duration);
});
socket.on("reactor_exploded", () => {
  showNotification("REACTOR EXPLODED!", "error");
  clearReactorTimer();
});
socket.on("reactor_stabilized", () => {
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

socket.on("vote_confirmed", () =>
  showNotification("Vote submitted!", "success"),
);
socket.on('voting_results', (data) => {
    console.log('VOTING RESULTS:', data);
    gameState.phase = 'results';
    
    gameState._votingTimerActive = false;
    
    document.getElementById('meeting-title').textContent = 'Results';
    
    let html = '<div class="results-container">';
    if (data.ejected) {
        html += `<h3 style="color: var(--accent-danger); font-size: 1.3rem;">${data.ejectedName} was ejected!</h3>`;
        html += `<p style="font-size: 1rem;">They were ${data.wasParasite ? 'a Parasite!' : 'innocent'}</p>`;
    } else if (data.tie) {
        html += '<h3 style="color: var(--accent-warning); font-size: 1.3rem;">Tie!</h3>';
        html += '<p>No one was ejected</p>';
    } else {
        html += '<h3 style="font-size: 1.3rem;">No one was ejected</h3>';
        html += '<p>Not enough votes or everyone skipped</p>';
    }
    html += '</div>';
    
    document.getElementById('voting-area').innerHTML = html;
    document.getElementById('voting-area').style.display = 'block';
});

socket.on('game_over', (data) => {
    gameState.phase = 'game_over';
    showScreen('gameOver');
    if (taskCooldownTimer) clearInterval(taskCooldownTimer);
    if (killCooldownTimer) clearInterval(killCooldownTimer);
    clearReactorTimer();
    
    const isHumanWin = data.winner === 'humans';
    const disconnectedList = data.disconnectedPlayers || [];
    
    document.getElementById('game-over-winner').innerHTML = `
        <h2 style="color: ${isHumanWin ? 'var(--accent-success)' : 'var(--accent-parasite)'}; font-size: 2.5rem; margin-bottom: 12px;">
            ${isHumanWin ? 'HUMANS WIN' : 'PARASITES WIN'}
        </h2>
        <p style="color: var(--text-secondary); font-size: 1.1rem;">${data.reason}</p>
    `;
    
    document.getElementById('game-over-players').innerHTML = data.players.map(p => {
        const isDisconnected = disconnectedList.includes(p.id);
        const roleColor = p.role === 'parasite' ? 'var(--accent-parasite)' : 'var(--accent-success)';
        const statusColor = p.alive ? 'var(--accent-success)' : 'var(--accent-danger)';
        
        return `
            <div class="player-slot">
                <div class="player-avatar">${p.name[0].toUpperCase()}</div>
                <div class="player-name">
                    ${p.name}
                    ${isDisconnected ? '<span class="disconnected-tag">DISCONNECTED</span>' : ''}
                </div>
                <div class="player-role" style="color: ${roleColor}; font-weight: 600;">
                    ${p.role.toUpperCase()}
                </div>
                <div class="player-status" style="color: ${statusColor}; font-weight: 600;">
                    ${p.alive ? 'ALIVE' : 'DEAD'}
                </div>
            </div>
        `;
    }).join('');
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
      return `
            <div class="player-slot">
                <div class="player-avatar">${p.name[0].toUpperCase()}</div>
                <div class="player-name">${p.name}</div>
                ${isHost ? '<span class="host-badge">HOST</span>' : ""}
                ${isYou ? '<span style="color: var(--accent-primary); margin-left: 8px; font-size: 0.85rem;">(You)</span>' : ""}
            </div>
        `;
    })
    .join("");

  const startBtn = document.getElementById("start-game-btn");
  const isHost = gameState.playerId === gameState.hostId;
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
        `${gameState.playerName} <span style="font-size:0.8rem;color:var(--accent-parasite);">(Team: ${others.join(",")})</span>`;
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
              return `<span style="color:var(--accent-danger);text-decoration:line-through;${isMe ? "font-weight:600;" : ""}">${p.name} [DEAD]</span>`;
            }
            return `<span style="${isMe ? "color:var(--accent-primary);font-weight:600;" : ""}">${p.name}</span>`;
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
      e.innerHTML = `- ${t.name} @ ${t.room}`;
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
    cd.style.cssText = "color:var(--accent-warning);";
    cd.textContent = `Cooldown: ${gameState.taskCooldown}s`;
    list.appendChild(cd);
  }
  gameState.tasks.forEach((task) => {
    const isDone = gameState.completedTasks.includes(task.id);
    const el = document.createElement("div");
    el.className = `task-item ${isDone ? "completed" : ""}`;
    el.innerHTML = `<span class="task-check">${isDone ? "DONE" : "TODO"}</span> ${task.name} <span style="font-size:0.75rem;color:var(--text-secondary);">@ ${task.room}</span>`;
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

  document.getElementById("task-title").textContent = task.name;
  const isCorrectRoom = task.room === gameState.currentRoom;
  const canStart =
    isCorrectRoom && gameState.isAlive && gameState.taskCooldown <= 0;

  document.getElementById("task-content").innerHTML = `
        <div class="task-minigame">
            <p style="margin-bottom:8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;"><circle cx="12" cy="10" r="3"/><path d="M12 21.7C17.3 17 20 13 20 10a8 8 0 1 0-16 0c0 3 2.7 7 8 11.7z"/></svg> Required: <strong>${task.room}</strong></p>
            <p style="margin-bottom:8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:middle;"><circle cx="12" cy="10" r="3"/><path d="M12 21.7C17.3 17 20 13 20 10a8 8 0 1 0-16 0c0 3 2.7 7 8 11.7z"/></svg> Current: <strong>${gameState.currentRoom}</strong></p>
            ${!isCorrectRoom ? '<p style="color:var(--accent-danger);margin-bottom:12px;">Move to ' + task.room + " first!</p>" : ""}
            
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
      },
      { once: true },
    );
  }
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
  showNotification("Task interrupted! " + data.reason, "error");
  taskModal.classList.remove("active");
});

socket.on("task_completed", (data) => {
  if (!gameState.completedTasks.includes(data.taskId)) {
    gameState.completedTasks.push(data.taskId);
  }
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
  c.innerHTML = `<button class="sabotage-btn kill-btn" id="kill-btn" ${gameState.killCooldown > 0 ? "disabled" : ""}>Kill ${gameState.killCooldown > 0 ? `(${gameState.killCooldown}s)` : ""}</button>`;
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
          `<button class="game-btn danger-btn kill-target-btn" data-target="${p.id}">${p.name}</button>`,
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
  c.innerHTML = `<div class="task-item" style="color:var(--accent-danger);">Active: ${s.toUpperCase()}</div><div class="task-item">Fix at: ${locs[s]}</div><button class="game-btn danger-btn" id="fix-btn" ${!canFix ? "disabled" : ""}>${canFix ? "Fix " + s : "Go to " + locs[s]}</button>`;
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
        `<div class="chat-message"><span class="msg-name" style="color:var(--accent-danger);">${m.playerName}:</span> ${m.message}</div>`,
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
          `<button class="vote-btn" data-vote="${p.id}">${p.name}</button>`,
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