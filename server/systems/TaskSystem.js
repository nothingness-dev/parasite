const { randomUUID } = require('node:crypto');
const Constants = require('../utils/Constants');
const RoleSpec = require('../../public/js/roles-spec');
const BalanceRules = require('../../public/js/balance-rules');

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class TaskSystem {
  assignRoles(players, parasiteCountOverride = null, enableVariants = true) {
    const playerCount = players.length;
    const rawCount = parasiteCountOverride || Constants.PARASITE_COUNT[playerCount] || 1;
    const maxAllowed = Math.max(1, BalanceRules.maxParasitesFor(playerCount));
    const parasiteCount = Math.max(1, Math.min(maxAllowed, rawCount));
    
    console.log(`Assigning roles: ${playerCount} players, ${parasiteCount} parasites`);
    
    const shuffled = shuffle(players);
    const parasites = shuffled.slice(0, parasiteCount);
    const humans = shuffled.slice(parasiteCount);
    
    const assignments = [];
    const parasiteVariantPool = RoleSpec.variantPool('parasite');
    const shuffledParasites = shuffle(parasites);
    const parasiteVariantAssignments = new Map();
    if (enableVariants) {
      parasiteVariantPool.forEach((variant, idx) => {
        if (shuffledParasites[idx]) parasiteVariantAssignments.set(shuffledParasites[idx].id, variant);
      });
    }
    parasites.forEach((p) => {
      const variant = parasiteVariantAssignments.get(p.id) || null;
      assignments.push({ playerId: p.id, role: 'parasite', name: p.name, variant });
    });

    const humanVariantPool = RoleSpec.variantPool('human');
    const shuffledHumans = shuffle(humans);
    const variantAssignments = new Map();
    if (enableVariants) {
      humanVariantPool.forEach((variant, idx) => {
        if (shuffledHumans[idx]) variantAssignments.set(shuffledHumans[idx].id, variant);
      });
    }
    humans.forEach(p => {
      const variant = variantAssignments.get(p.id) || null;
      assignments.push({ playerId: p.id, role: 'human', name: p.name, variant });
    });
    
    return shuffle(assignments);
  }

  generateTasks(assignments, taskCountOverride = null) {
    const tasks = {};
    const humanPlayers = assignments.filter(a => a.role === 'human');
    const parasitePlayers = assignments.filter(a => a.role === 'parasite');
    
    const availableTaskTemplates = [...Constants.TASKS];
    const tasksPerPlayer = taskCountOverride || Constants.TASKS_PER_PLAYER;

    humanPlayers.forEach((human) => {
      const shuffledTemplates = shuffle(availableTaskTemplates);
      const playerTasks = Array.from({ length: tasksPerPlayer }, (_, i) => {
        const template = shuffledTemplates[i % shuffledTemplates.length];
        return {
          id: `task_${template.minigame}_${human.playerId}_${i}_${Date.now()}`,
          name: template.name,
          minigame: template.minigame,
          room: template.room,
          completed: false,
          assignedTo: human.playerId,
          isFake: false,
        };
      });
      tasks[human.playerId] = playerTasks;
    });
    
    parasitePlayers.forEach(parasite => {
      tasks[parasite.playerId] = Constants.FAKE_TASKS.map((template, i) => ({
        ...template,
        id: `fake_${template.id}_${parasite.playerId}_${i}`,
        name: template.name,
        room: template.room,
        completed: false,
        assignedTo: parasite.playerId,
        isFake: true
      }));
    });
    
    return tasks;
  }

  completeTask(roomId, playerId, taskId, gameState) {
    const state = gameState.getState(roomId);
    const playerTasks = state.tasks[playerId] || [];
    const task = playerTasks.find(t => t.id === taskId);
    
    if (!task) throw new Error('Task not found');
    if (task.isFake) throw new Error('Cannot complete fake tasks');
    
    gameState.completeTask(roomId, playerId, taskId);
    console.log(`Task completed: ${task.name} by player ${playerId}`);
  }

  redistributeTasks(roomId, deadPlayerId, gameState, io, playerManager) {
    const state = gameState.getState(roomId);
    
    const deadPlayerTasks = (state.tasks[deadPlayerId] || []).filter(t => !t.isFake);
    const completedTasks = state.completedTasks[deadPlayerId] || [];
    const incompleteTasks = deadPlayerTasks.filter(t => !completedTasks.includes(t.id));
    
    if (incompleteTasks.length === 0) {
      console.log(`Dead player had no incomplete tasks to redistribute`);
      return;
    }
    
    const aliveHumans = Object.entries(state.players)
      .filter(([id, data]) => data.role === 'human' && state.aliveStatus[id] && id !== deadPlayerId)
      .map(([id]) => id);
    
    if (aliveHumans.length === 0) {
      console.log('No alive humans to redistribute tasks to - tasks lost!');
      return;
    }
    
    const deadPlayer = playerManager.getPlayer(deadPlayerId);
    
    console.log(`\n=== TASK REDISTRIBUTION ===`);
    console.log(`Dead: ${deadPlayer?.name} | Incomplete tasks: ${incompleteTasks.length}`);
    console.log(`Alive humans: ${aliveHumans.length}`);
    
    const totalHumans = aliveHumans.length;
    const totalTasks = incompleteTasks.length;
    const basePerHuman = Math.floor(totalTasks / totalHumans);
    const remainder = totalTasks % totalHumans;
    
    console.log(`Distribution: ${basePerHuman} base each, ${remainder} will get +1 extra`);

    const distributionCount = {};
    const transferredSamples = {};
    aliveHumans.forEach(id => { distributionCount[id] = 0; transferredSamples[id] = false; });
    
    const shuffledTasks = shuffle(incompleteTasks);
    
    for (let round = 0; round < basePerHuman; round++) {
      aliveHumans.forEach(humanId => {
        const taskIndex = aliveHumans.indexOf(humanId) + (round * totalHumans);
        if (taskIndex < shuffledTasks.length) {
          const task = shuffledTasks[taskIndex];
          const assigned = this.assignTaskToHuman(roomId, humanId, task, deadPlayerId, state, playerManager, io);
          if (assigned) {
            distributionCount[humanId]++;
            if (assigned.stage === 2 && assigned.minigame === 'delivery') transferredSamples[humanId] = true;
          }
        }
      });
    }
    
    if (remainder > 0) {
      const startIndex = basePerHuman * totalHumans;
      const shuffledHumans = shuffle(aliveHumans);
      
      for (let i = 0; i < remainder; i++) {
        const humanId = shuffledHumans[i];
        const task = shuffledTasks[startIndex + i];
        if (task) {
          const assigned = this.assignTaskToHuman(roomId, humanId, task, deadPlayerId, state, playerManager, io);
          if (assigned) {
            distributionCount[humanId]++;
            if (assigned.stage === 2 && assigned.minigame === 'delivery') transferredSamples[humanId] = true;
          }
        }
      }
    }
    

    console.log(`\nFinal distribution:`);
    aliveHumans.forEach(hid => {
      const human = playerManager.getPlayer(hid);
      const totalNow = (state.tasks[hid] || []).filter(t => !t.isFake).length;
      console.log(`  ${human?.name}: +${distributionCount[hid]} tasks (total: ${totalNow})`);
    });
    

    state.tasks[deadPlayerId] = (state.tasks[deadPlayerId] || []).filter(t => t.isFake || completedTasks.includes(t.id));
    

    aliveHumans.forEach(hid => {
      const humanPlayer = playerManager.getPlayer(hid);
      if (humanPlayer) {
        const humanSocket = io.sockets.sockets.get(humanPlayer.socketId);
        if (humanSocket) {
          humanSocket.emit('tasks_updated', {
            tasks: state.tasks[hid],
            completedTasks: state.completedTasks[hid] || [],
            role: 'human'
          });
          
          const newCount = distributionCount[hid] || 0;
          if (newCount > 0) {
            const hasSample = Boolean(transferredSamples[hid]);
            humanSocket.emit('task_redistributed', {
              count: newCount,
              transferredSample: hasSample,
              deadName: deadPlayer?.name || 'Unknown',
              message: hasSample
                ? `${newCount} new task(s) from ${deadPlayer?.name || 'crewmate'} (includes sealed sample for Lab)`
                : `${newCount} new task(s) from deceased crewmate ${deadPlayer?.name || 'Unknown'}`
            });
          }
        }
      }
    });
    
    console.log(`=== REDISTRIBUTION COMPLETE ===\n`);
  }

  assignTaskToHuman(roomId, humanId, task, originalOwnerId, state, playerManager, io) {
    if (!task || task.isFake) return null;
    const ownerDone = state.completedTasks?.[originalOwnerId] || [];
    if (ownerDone.includes(task.id)) return null;
    const sourceTaskId = task.sourceTaskId || task.id;
    const alreadyTransferred = Object.values(state.tasks || {}).some((list) =>
      Array.isArray(list) &&
      list.some((item) => item && !item.isFake && item.originalOwner === originalOwnerId && item.sourceTaskId === sourceTaskId),
    );
    if (alreadyTransferred) return null;
    const newTask = {
      ...task,
      id: `task_redist_${randomUUID()}`,
      assignedTo: humanId,
      originalOwner: originalOwnerId,
      sourceTaskId,
      completed: false,
      isFake: false,
      ...(task.checkpoint ? { checkpoint: { ...task.checkpoint, state: task.checkpoint.state ? { ...task.checkpoint.state } : undefined } } : {}),
    };
    
    if (!state.tasks[humanId]) state.tasks[humanId] = [];
    state.tasks[humanId].push(newTask);
    
    return newTask;
  }

  checkAllTasksComplete(roomId, state) {
    const allHumans = Object.entries(state.players)
      .filter(([id, data]) => data.role === 'human' && state.aliveStatus[id])
      .map(([id]) => id);
    
    if (allHumans.length === 0) return false;
    
    let totalTasks = 0;
    let totalCompleted = 0;
    
    allHumans.forEach(playerId => {
      const playerTasks = (state.tasks[playerId] || []).filter(t => !t.isFake);
      const completedTasks = state.completedTasks[playerId] || [];
      totalTasks += playerTasks.length;
      playerTasks.forEach(task => {
        if (completedTasks.includes(task.id)) totalCompleted++;
      });
    });
    
    console.log(`Task progress: ${totalCompleted}/${totalTasks}`);
    return totalTasks > 0 && totalCompleted >= totalTasks;
  }
}

module.exports = TaskSystem;
