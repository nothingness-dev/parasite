// Task minigame lifecycle, cleanup registry, and classic instrument renderers.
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

