const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const GameState = require("./server/core/GameState");
const PhaseManager = require("./server/core/PhaseManager");
const EventValidator = require("./server/core/EventValidator");
const RoomManager = require("./server/rooms/RoomManager");
const PlayerManager = require("./server/state/PlayerManager");
const TaskSystem = require("./server/systems/TaskSystem");
const SabotageSystem = require("./server/systems/SabotageSystem");
const VotingSystem = require("./server/systems/VotingSystem");
const Constants = require("./server/utils/Constants");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingTimeout: 60000,
  pingInterval: 25000,
});

app.use(express.static(path.join(__dirname, "public")));

const gameState = new GameState();
const roomManager = new RoomManager();
const playerManager = new PlayerManager();
const phaseManager = new PhaseManager();
const eventValidator = new EventValidator();
const taskSystem = new TaskSystem();
const sabotageSystem = new SabotageSystem();
const votingSystem = new VotingSystem();

const roomTimers = new Map();
const taskCooldowns = new Map();
const reactorTimers = new Map();
const moveTimers = new Map();

function sendPersonalizedRoomData(roomId) {
  const state = gameState.getState(roomId);
  const allPlayers = roomManager.getPlayers(roomId);

  if (allPlayers.length === 0) return;

  allPlayers.forEach((player) => {
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (!playerSocket) return;

    const isParasite = state.parasiteIds.includes(player.id);
    const isDead = !state.aliveStatus[player.id];
    const playerRoom = player.currentRoom || "Lab";

    const roomPlayers = {};
    Constants.ROOMS.forEach((room) => {
      roomPlayers[room] = [];
    });

    allPlayers.forEach((p) => {
      const room = p.currentRoom || "Lab";
      if (!roomPlayers[room]) roomPlayers[room] = [];

      const pid = p.id;
      const playerIsAlive = state.aliveStatus[pid];
      const body = state.deadBodies.find((b) => b.playerId === pid);

      const showDetails = room === playerRoom || isDead;

      if (showDetails) {
        if (playerIsAlive) {
          roomPlayers[room].push({ id: pid, name: p.name, isAlive: true });
        } else if (body) {
          if (body.reported) {
            roomPlayers[room].push({
              id: pid,
              name: p.name,
              isAlive: false,
              isDead: true,
              reported: true,
            });
          } else if (isDead || room === playerRoom) {
            roomPlayers[room].push({
              id: pid,
              name: p.name,
              isAlive: false,
              isDead: true,
              reported: false,
            });
          } else {
            roomPlayers[room].push({ id: pid, name: p.name, isAlive: true });
          }
        }
      }
    });

    let visibleBodies = [];
    if (isDead) {
      visibleBodies = state.deadBodies;
    } else {
      visibleBodies = state.deadBodies.filter(
        (b) => b.reported === true || b.room === playerRoom,
      );
    }

    const unreportedInRoom = state.deadBodies.filter(
      (b) => b.room === playerRoom && !b.reported,
    );

    playerSocket.emit("bodies_update", {
      bodies: state.deadBodies,
      visibleBodies: visibleBodies,
      roomPlayers: roomPlayers,
      playerRoom: playerRoom,
      canSeeAll: isDead,
      isParasite: isParasite,
      isDead: isDead,
      unreportedInRoom: unreportedInRoom,
    });
  });
}

function checkGameEnd(roomId) {
  const state = gameState.getState(roomId);
  if (state.phase === "game_over") return true;

  const allPlayers = roomManager.getPlayers(roomId);
  const alivePlayers = allPlayers.filter((p) => state.aliveStatus[p.id]);
  const aliveParasites = alivePlayers.filter((p) => p.role === "parasite");
  const aliveHumans = alivePlayers.filter((p) => p.role === "human");

  if (aliveParasites.length === 0) {
    endGame(roomId, "humans", "All parasites eliminated");
    return true;
  } else if (aliveParasites.length >= aliveHumans.length) {
    endGame(roomId, "parasites", "Parasites outnumber humans");
    return true;
  }
  return false;
}

function endGame(roomId, winner, reason) {
  const state = gameState.getState(roomId);
  if (state.phase === "game_over") return;

  if (roomTimers.has(roomId)) clearTimeout(roomTimers.get(roomId));
  if (reactorTimers.has(roomId)) clearTimeout(reactorTimers.get(roomId));
  roomTimers.delete(roomId);
  reactorTimers.delete(roomId);
  taskCooldowns.delete(roomId);
  moveTimers.delete(roomId);

  phaseManager.transitionPhase(roomId, "game_over", gameState);

  const finalPlayers = roomManager.getPlayers(roomId).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    alive: state.aliveStatus[p.id],
  }));

  io.to(roomId).emit("game_over", {
    winner,
    reason,
    players: finalPlayers,
    phase: "game_over",
  });
}

function startGameplayPhase(roomId) {
  phaseManager.transitionPhase(roomId, "gameplay", gameState);

  const state = gameState.getState(roomId);
  state.doors = {
    Lab: false,
    Reactor: false,
    Security: false,
    Storage: false,
    MedBay: false,
    Communications: false,
  };
  state.activeSabotage = null;
  state.emergencyMeetings = 1;

  io.to(roomId).emit("phase_changed", {
    phase: "gameplay",
    roomState: {
      players: state.players,
      sabotages: state.sabotages,
      doors: state.doors,
      emergencyMeetings: state.emergencyMeetings,
    },
  });

  sabotageSystem.initializeSabotages(roomId, gameState, io);
  sendPersonalizedRoomData(roomId);

  const allPlayers = roomManager.getPlayers(roomId);
  allPlayers.forEach((player) => {
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (playerSocket) {
      playerSocket.emit("tasks_updated", {
        tasks: gameState.getPlayerTasks(roomId, player.id),
        completedTasks: state.completedTasks[player.id] || [],
        role: player.role,
      });
    }
  });
}

function startMeeting(roomId, callerId, reason) {
  if (roomTimers.has(roomId)) clearTimeout(roomTimers.get(roomId));
  if (reactorTimers.has(roomId)) {
    clearTimeout(reactorTimers.get(roomId));
    reactorTimers.delete(roomId);
  }

  phaseManager.transitionPhase(roomId, "meeting", gameState);
  gameState.clearVotes(roomId);

  const callerName =
    callerId === "system"
      ? "System"
      : playerManager.getPlayer(callerId)?.name || "Unknown";

  io.to(roomId).emit("meeting_started", {
    callerId,
    callerName,
    reason,
    duration: Constants.MEETING_DURATION,
    phase: "meeting",
  });

  roomTimers.set(
    roomId,
    setTimeout(() => startVoting(roomId), Constants.MEETING_DURATION),
  );
}

function startVoting(roomId) {
  if (roomTimers.has(roomId)) clearTimeout(roomTimers.get(roomId));
  phaseManager.transitionPhase(roomId, "voting", gameState);

  const state = gameState.getState(roomId);
  const alivePlayers = roomManager
    .getPlayers(roomId)
    .filter((p) => state.aliveStatus[p.id])
    .map((p) => ({ id: p.id, name: p.name }));

  console.log(
    `Voting started in ${roomId}. Alive players: ${alivePlayers.length}`,
  );

  io.to(roomId).emit("voting_started", {
    duration: Constants.VOTING_DURATION,
    players: alivePlayers,
    phase: "voting",
  });

  roomTimers.set(
    roomId,
    setTimeout(() => {
      console.log(`Voting timer ended for ${roomId}, forcing endVoting`);
      endVoting(roomId);
    }, Constants.VOTING_DURATION),
  );
}

function endVoting(roomId) {
  if (roomTimers.has(roomId)) {
    clearTimeout(roomTimers.get(roomId));
    roomTimers.delete(roomId);
  }

  const state = gameState.getState(roomId);

  if (state.phase !== "voting") {
    console.log(`endVoting called but phase is ${state.phase}, ignoring`);
    return;
  }

  const result = votingSystem.tallyVotes(roomId, state);

  console.log(`Vote results:`, result);

  let ejectedPlayer = null;
  if (result.ejected) {
    ejectedPlayer = playerManager.getPlayer(result.ejected);
    if (ejectedPlayer) {
      console.log(`Ejecting ${ejectedPlayer.name} (${ejectedPlayer.role})`);
      playerManager.setPlayerAlive(ejectedPlayer.id, false);
      gameState.setPlayerAlive(roomId, ejectedPlayer.id, false);
    }
  }

  phaseManager.transitionPhase(roomId, "results", gameState);

  io.to(roomId).emit("voting_results", {
    votes: result.voteCount,
    ejected: result.ejected,
    ejectedName: ejectedPlayer?.name || null,
    wasParasite: ejectedPlayer ? ejectedPlayer.role === "parasite" : false,
    tie: result.tie,
    phase: "results",
  });

  setTimeout(() => {
    if (!checkGameEnd(roomId)) startGameplayPhase(roomId);
  }, Constants.RESULTS_DURATION);
}

io.on("connection", (socket) => {
  console.log(`Player connected: ${socket.id}`);

  socket.on("create_room", (data) => {
    try {
      const { playerName } = data;
      eventValidator.validatePlayerName(playerName);

      const roomId = roomManager.generateRoomId();
      const player = playerManager.createPlayer(socket.id, playerName, roomId);

      roomManager.createRoom(roomId, player);
      gameState.initializeRoom(roomId);
      gameState.setHost(roomId, player.id);

      socket.join(roomId);

      socket.emit("room_created", {
        roomId,
        playerId: player.id,
        hostId: player.id,
        players: roomManager.getPlayers(roomId),
      });

      io.to(roomId).emit("player_joined", {
        players: roomManager.getPlayers(roomId),
        hostId: roomManager.getHostId(roomId),
      });
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("join_room", (data) => {
    try {
      const { playerName, roomId } = data;
      eventValidator.validatePlayerName(playerName);
      eventValidator.validateRoomId(roomId);

      if (!roomManager.roomExists(roomId)) throw new Error("Room not found");
      if (roomManager.isRoomFull(roomId)) throw new Error("Room is full");
      if (gameState.getPhase(roomId) !== "lobby")
        throw new Error("Game already started");

      const player = playerManager.createPlayer(socket.id, playerName, roomId);
      roomManager.addPlayer(roomId, player);
      socket.join(roomId);

      socket.emit("room_joined", {
        roomId,
        playerId: player.id,
        hostId: roomManager.getHostId(roomId),
        players: roomManager.getPlayers(roomId),
      });

      io.to(roomId).emit("player_joined", {
        players: roomManager.getPlayers(roomId),
        hostId: roomManager.getHostId(roomId),
      });
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("start_game", (data) => {
    try {
      const { roomId } = data;

      const hostId = roomManager.getHostId(roomId);
      if (socket.id !== playerManager.getPlayer(hostId)?.socketId)
        throw new Error("Only host can start");

      const players = roomManager.getPlayers(roomId);
      if (players.length < Constants.MIN_PLAYERS)
        throw new Error(`Need ${Constants.MIN_PLAYERS}+ players`);

      taskCooldowns.set(roomId, new Map());
      moveTimers.set(roomId, new Map());

      const assignments = taskSystem.assignRoles(players);
      assignments.forEach((a) => {
        const p = playerManager.getPlayer(a.playerId);
        if (p) p.role = a.role;
      });

      gameState.setPlayerRoles(roomId, assignments);
      const tasks = taskSystem.generateTasks(assignments);
      gameState.setTasks(roomId, tasks);

      phaseManager.transitionPhase(roomId, "role_reveal", gameState);

      const parasiteIds = gameState.getParasiteIds(roomId);
      const parasiteNames = parasiteIds.map(
        (id) => playerManager.getPlayer(id)?.name || "Unknown",
      );

      [...roomManager.getPlayers(roomId)]
        .sort(() => Math.random() - 0.5)
        .forEach((player) => {
          const ps = io.sockets.sockets.get(player.socketId);
          if (ps)
            setTimeout(
              () =>
                ps.emit("role_assigned", {
                  role: player.role,
                  tasks: tasks[player.id] || [],
                  parasiteTeam: player.role === "parasite" ? parasiteNames : [],
                  parasiteIds: player.role === "parasite" ? parasiteIds : [],
                }),
              Math.random() * 2000,
            );
        });

      io.to(roomId).emit("phase_changed", {
        phase: "role_reveal",
        duration: Constants.ROLE_REVEAL_TIME + 2000,
      });
      setTimeout(
        () => startGameplayPhase(roomId),
        Constants.ROLE_REVEAL_TIME + 2000,
      );
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("move_to_room", (data) => {
    try {
      const { roomId, playerId, targetRoom } = data;

      const player = playerManager.getPlayer(playerId);

      if (!gameState.getState(roomId).aliveStatus[playerId]) {
        throw new Error("Dead players cannot move");
      }

      if (player.currentRoom === targetRoom) {
        socket.emit("error", { message: "You are already in this room!" });
        return;
      }

      const state = gameState.getState(roomId);
      if (state.doors[targetRoom]) {
        throw new Error("This room is locked!");
      }
      const validRooms = [
        "Lab",
        "Reactor",
        "Security",
        "Storage",
        "MedBay",
        "Communications",
      ];
      if (!validRooms.includes(targetRoom)) {
        throw new Error("Invalid room");
      }

      if (state.phase !== "gameplay") {
        throw new Error("Cannot move during this phase");
      }

      const mt = moveTimers.get(roomId);
      if (mt) {
        const lastMove = mt.get(playerId) || 0;
        if (Date.now() - lastMove < 2000) {
          throw new Error("Moving too fast! Wait before moving again.");
        }
      }

      const currentRoom = player.currentRoom;

      socket.emit("move_started", {
        from: currentRoom,
        to: targetRoom,
        duration: 2000,
      });

      let progress = 0;
      const progressInterval = setInterval(() => {
        progress += 10;
        socket.emit("move_progress_update", {
          progress: Math.min(progress, 100),
          from: currentRoom,
          to: targetRoom,
        });
        if (progress >= 100) {
          clearInterval(progressInterval);
        }
      }, 200);

      setTimeout(() => {
        clearInterval(progressInterval);
        gameState.updatePlayerRoom(roomId, playerId, targetRoom);

        player.currentRoom = targetRoom;

        socket.emit("room_moved", {
          playerId,
          currentRoom: targetRoom,
          previousRoom: currentRoom,
        });

        socket.emit("move_completed", {
          room: targetRoom,
          from: currentRoom,
        });

        socket.emit("move_progress_update", { progress: 0 });

        sendPersonalizedRoomData(roomId);

        if (player.role === "human" && state.aliveStatus[playerId]) {
          const unreportedBodies = state.deadBodies.filter(
            (body) => body.room === targetRoom && !body.reported,
          );

          if (unreportedBodies.length > 0) {
            socket.emit("body_discovered_in_room", {
              room: targetRoom,
              bodyId: unreportedBodies[0].bodyId,
              bodyName: unreportedBodies[0].playerName,
              bodyCount: unreportedBodies.length,
            });
          }
        }

        if (mt) {
          mt.set(playerId, Date.now());
        }

        console.log(
          `${player.name} moved from ${currentRoom} to ${targetRoom}`,
        );
      }, 2000);
    } catch (error) {
      socket.emit("error", { message: error.message });
      console.log("Move error:", error.message);
    }
  });

  socket.on("kill_player", (data) => {
    try {
      const { roomId, playerId, targetPlayerId } = data;
      const player = playerManager.getPlayer(playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites can kill");

      const state = gameState.getState(roomId);
      if (
        player.currentRoom !==
        playerManager.getPlayer(targetPlayerId)?.currentRoom
      )
        throw new Error("Same room required");
      if (!state.aliveStatus[targetPlayerId]) throw new Error("Already dead");
      if (state.parasiteIds.includes(targetPlayerId))
        throw new Error("Cannot kill parasite");

      const now = Date.now();
      if (
        now - gameState.getKillCooldown(roomId, playerId) <
        Constants.KILL_COOLDOWN
      )
        throw new Error(
          `Cooldown! Wait ${Math.ceil((Constants.KILL_COOLDOWN - (now - gameState.getKillCooldown(roomId, playerId))) / 1000)}s`,
        );

      const tp = playerManager.getPlayer(targetPlayerId);
      const tr = tp.currentRoom;

      if (tp.role === "human") {
        taskSystem.redistributeTasks(
          roomId,
          targetPlayerId,
          gameState,
          io,
          playerManager,
        );
      }

      gameState.killPlayer(roomId, targetPlayerId, playerId, tr);
      gameState.setKillCooldown(roomId, playerId, now);

      socket.emit("kill_confirmed", {
        targetId: targetPlayerId,
        targetName: tp.name,
      });

      const ts = io.sockets.sockets.get(tp.socketId);
      if (ts) {
        ts.emit("you_were_killed");
        ts.emit("dead_chat_enabled");
      }

      state.parasiteIds.forEach((pid) => {
        if (pid !== playerId) {
          const ps = io.sockets.sockets.get(
            playerManager.getPlayer(pid)?.socketId,
          );
          if (ps)
            ps.emit("parasite_kill_update", { victimName: tp.name, room: tr });
        }
      });

      sendPersonalizedRoomData(roomId);
      checkGameEnd(roomId);
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("report_body", (data) => {
    try {
      const { roomId, playerId, bodyId } = data;
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot report");

      const body = state.deadBodies.find((b) => b.bodyId === bodyId);
      if (!body) throw new Error("Body not found");
      if (body.reported) throw new Error("Already reported");

      const player = playerManager.getPlayer(playerId);
      if (body.room !== player.currentRoom)
        throw new Error("Same room required");

      body.reported = true;
      body.reportedBy = playerId;

      sendPersonalizedRoomData(roomId);
      startMeeting(roomId, playerId, "body_reported");
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("call_emergency", (data) => {
    try {
      const { roomId, playerId } = data;
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot call");
      if (state.phase !== "gameplay") throw new Error("Not gameplay");
      if (state.emergencyMeetings <= 0) throw new Error("No meetings left");
      gameState.useEmergencyMeeting(roomId);
      startMeeting(roomId, playerId, "emergency_called");
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("complete_task", (data) => {
    try {
      const { roomId, playerId, taskId } = data;
      const player = playerManager.getPlayer(playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");

      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) throw new Error("Dead cannot do tasks");
      if (state.activeSabotage?.type === "lights" && Math.random() < 0.5)
        throw new Error("Too dark!");

      const cd = taskCooldowns.get(roomId);
      if (cd && Date.now() - (cd.get(playerId) || 0) < Constants.TASK_COOLDOWN)
        throw new Error("Cooldown");

      taskSystem.completeTask(roomId, playerId, taskId, gameState);
      if (cd) cd.set(playerId, Date.now());

      socket.emit("task_completed", { taskId });
      socket.emit("tasks_updated", {
        tasks: gameState.getPlayerTasks(roomId, playerId),
        completedTasks: state.completedTasks[playerId] || [],
        role: "human",
      });

      if (taskSystem.checkAllTasksComplete(roomId, state))
        endGame(roomId, "humans", "All tasks done");
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });
  socket.on('start_task', (data) => {
      try {
        const { roomId, playerId, taskId } = data;
        const player = playerManager.getPlayer(playerId);
        
        if (!player || player.role !== 'human') throw new Error('Only humans can do tasks');
        
        const state = gameState.getState(roomId);
        if (!state.aliveStatus[playerId]) throw new Error('Dead players cannot do tasks');
        
        // Check cooldown
        const cooldowns = taskCooldowns.get(roomId);
        if (cooldowns && Date.now() - (cooldowns.get(playerId) || 0) < Constants.TASK_COOLDOWN) {
          throw new Error('Task cooldown active');
        }
        
        // Check if task exists and player is in correct room
        const playerTasks = state.tasks[playerId] || [];
        const task = playerTasks.find(t => t.id === taskId);
        if (!task) throw new Error('Task not found');
        if (task.room && gameState.getPlayerRoom(roomId, playerId) !== task.room) {
          throw new Error('Wrong room for this task');
        }
        
        // Lights out = 50% fail
        if (state.activeSabotage?.type === 'lights' && Math.random() < 0.5) {
          throw new Error('Too dark! Task failed.');
        }
        
        // Task duration based on type
        const taskDuration = 3000 + Math.floor(Math.random() * 3000); // 3-6 seconds
        
        // Send task started with duration
        socket.emit('task_started', { 
          taskId, 
          taskName: task.name,
          duration: taskDuration 
        });
        
        // Notify room that someone is doing a task (vulnerable)
        io.to(roomId).emit('player_doing_task', {
          playerId,
          playerName: player.name,
          room: gameState.getPlayerRoom(roomId, playerId)
        });
        
        // Simulate task progress
        let progress = 0;
        const progressInterval = setInterval(() => {
          progress += (100 / (taskDuration / 200));
          socket.emit('task_progress', { 
            taskId, 
            progress: Math.min(Math.floor(progress), 100) 
          });
          
          // Check if player moved or died during task
          if (!state.aliveStatus[playerId] || 
              gameState.getPlayerRoom(roomId, playerId) !== task.room) {
            clearInterval(progressInterval);
            socket.emit('task_interrupted', { taskId, reason: 'Moved or died' });
            return;
          }
          
          if (progress >= 100) {
            clearInterval(progressInterval);
          }
        }, 200);
        
        // Complete task after duration
        setTimeout(() => {
          clearInterval(progressInterval);
          
          // Verify player still alive and in room
          if (!state.aliveStatus[playerId] || 
              gameState.getPlayerRoom(roomId, playerId) !== task.room) {
            socket.emit('task_interrupted', { taskId, reason: 'Moved or died' });
            return;
          }
          
          taskSystem.completeTask(roomId, playerId, taskId, gameState);
          if (cooldowns) cooldowns.set(playerId, Date.now());
          
          socket.emit('task_completed', { taskId, taskName: task.name });
          socket.emit('tasks_updated', { 
            tasks: gameState.getPlayerTasks(roomId, playerId),
            completedTasks: state.completedTasks[playerId] || [],
            role: 'human'
          });
          
          io.to(roomId).emit('player_task_done', {
            playerId,
            playerName: player.name
          });
          
          if (taskSystem.checkAllTasksComplete(roomId, state)) {
            endGame(roomId, 'humans', 'All tasks completed');
          }
        }, taskDuration);
        
      } catch (error) {
        socket.emit('error', { message: error.message });
      }
    });
  socket.on("fix_sabotage", (data) => {
    try {
      const { roomId, playerId, sabotageType } = data;
      const player = playerManager.getPlayer(playerId);
      if (!player || player.role !== "human") throw new Error("Only humans");

      const state = gameState.getState(roomId);
      if (!state.activeSabotage || state.activeSabotage.type !== sabotageType)
        throw new Error("No active sabotage");

      const required = {
        lights: "Lab",
        reactor: "Reactor",
        doors: "Security",
        comms: "Communications",
      }[sabotageType];
      if (player.currentRoom !== required) throw new Error(`Go to ${required}`);

      socket.emit("fix_progress_start", { sabotageType });
      let progress = 0;
      const pi = setInterval(() => {
        progress += 25;
        socket.emit("fix_progress_update", {
          progress: Math.min(progress, 100),
        });
        if (progress >= 100) clearInterval(pi);
      }, 1000);

      setTimeout(() => {
        clearInterval(pi);
        sabotageSystem.clearSabotage(
          roomId,
          sabotageType,
          gameState,
          io,
          reactorTimers,
        );
        socket.emit("fix_completed", { sabotageType });
        io.to(roomId).emit("sabotage_fixed", {
          sabotageType,
          fixedBy: player.name,
        });
      }, 4000);
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("trigger_sabotage", (data) => {
    try {
      const { roomId, playerId, sabotageType } = data;
      const player = playerManager.getPlayer(playerId);
      if (!player || player.role !== "parasite")
        throw new Error("Only parasites");
      sabotageSystem.triggerSabotage(
        roomId,
        sabotageType,
        gameState,
        io,
        reactorTimers,
        () => endGame(roomId, "parasites", "Reactor exploded!"),
      );
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("chat_message", (data) => {
    try {
      const { roomId, playerId, message } = data;
      const player = playerManager.getPlayer(playerId);
      const state = gameState.getState(roomId);
      if (!state.aliveStatus[playerId]) {
        socket.emit("error", { message: "Use Ghost Chat" });
        return;
      }
      if (state.activeSabotage?.type === "comms") {
        socket.emit("error", { message: "Comms down!" });
        return;
      }
      const phase = gameState.getPhase(roomId);
      if (phase === "gameplay" || phase === "meeting" || phase === "voting")
        io.to(roomId).emit("chat_message", {
          playerId,
          playerName: player.name,
          message: message.substring(0, 200),
        });
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("dead_chat_message", (data) => {
    try {
      const { roomId, playerId, message } = data;
      const player = playerManager.getPlayer(playerId);
      const state = gameState.getState(roomId);
      if (state.aliveStatus[playerId]) {
        socket.emit("error", { message: "Only dead" });
        return;
      }
      const cm = {
        playerId,
        playerName: player.name,
        message: message.substring(0, 200),
      };
      gameState.addDeadChat(roomId, cm);
      roomManager.getPlayers(roomId).forEach((p) => {
        if (!state.aliveStatus[p.id]) {
          const ps = io.sockets.sockets.get(p.socketId);
          if (ps) ps.emit("dead_chat_message", cm);
        }
      });
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("submit_vote", (data) => {
    try {
      const { roomId, playerId, votedPlayerId } = data;

      if (playerId === votedPlayerId) {
        socket.emit("error", { message: "You cannot vote for yourself!" });
        return;
      }

      const state = gameState.getState(roomId);

      if (state.phase !== "voting") {
        socket.emit("error", { message: "Voting phase has ended" });
        return;
      }

      if (state.votes[playerId]) {
        socket.emit("error", { message: "You already voted!" });
        return;
      }

      if (!state.aliveStatus[playerId]) {
        socket.emit("error", { message: "Dead players cannot vote" });
        return;
      }

      if (votedPlayerId !== "skip" && !state.aliveStatus[votedPlayerId]) {
        socket.emit("error", { message: "Cannot vote for dead player" });
        return;
      }

      votingSystem.castVote(roomId, playerId, votedPlayerId, gameState);
      socket.emit("vote_confirmed");

      console.log(
        `${playerManager.getPlayer(playerId)?.name} voted for ${votedPlayerId}`,
      );

      const totalAlive = roomManager
        .getPlayers(roomId)
        .filter((p) => state.aliveStatus[p.id]).length;
      const votedCount = Object.keys(state.votes).length;

      io.to(roomId).emit("vote_update", {
        votedCount: votedCount,
        totalAlive: totalAlive,
      });

      if (votingSystem.checkAllVoted(roomId, gameState, roomManager)) {
        console.log(`All players voted in ${roomId}, ending voting early`);
        // Clear the timer and end voting
        if (roomTimers.has(roomId)) {
          clearTimeout(roomTimers.get(roomId));
          roomTimers.delete(roomId);
        }
        setTimeout(() => endVoting(roomId), 1500);
      }
    } catch (error) {
      socket.emit("error", { message: error.message });
    }
  });

  socket.on("disconnect", () => {
    const player = playerManager.getPlayerBySocket(socket.id);
    if (player && player.roomId && roomManager.roomExists(player.roomId)) {
      const state = gameState.getState(player.roomId);
      roomManager.removePlayer(player.roomId, player.id);
      gameState.setPlayerAlive(player.roomId, player.id, false);

      io.to(player.roomId).emit("player_disconnected", {
        playerId: player.id,
        playerName: player.name,
        hostId: roomManager.getHostId(player.roomId),
        players: roomManager.getPlayers(player.roomId),
      });

      if (["gameplay", "meeting", "voting"].includes(state.phase))
        checkGameEnd(player.roomId);

      if (roomManager.getPlayerCount(player.roomId) === 0) {
        for (const [k, t] of roomTimers)
          if (k && k.toString().includes(player.roomId)) clearTimeout(t);
        for (const [k, t] of reactorTimers)
          if (k && k.toString().includes(player.roomId)) clearTimeout(t);
        roomTimers.delete(player.roomId);
        reactorTimers.delete(player.roomId);
        taskCooldowns.delete(player.roomId);
        moveTimers.delete(player.roomId);
        roomManager.deleteRoom(player.roomId);
        gameState.deleteRoom(player.roomId);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () =>
  console.log(`Parasite running on port ${PORT}`),
);
