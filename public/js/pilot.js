// Input belongs to the active scene. Menus, text fields and dialogs retain native keys.
window.Pilot=(()=>{
  if(!window.RoomExplorer?.steer)return;
  const game=document.getElementById('screen-game');
  const view=document.getElementById('room-interior');
  const byId=id=>document.getElementById(id);
  const read=(key,def)=>{try{return localStorage.getItem('flight.'+key)??def}catch{return def}};
  const save=(key,value)=>{try{localStorage.setItem('flight.'+key,value)}catch{}};
  const directions={KeyW:[0,-1],KeyA:[-1,0],KeyS:[0,1],KeyD:[1,0],
    ArrowUp:[0,-1],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowRight:[1,0]};
  const keys=new Set();
  let choices=[],chosen=null;
  let pad=null,timer=0,stickId=null,target=null,scale=1,camera=null,width,height,stepAt=0;
  const playing=()=>G.phase==='gameplay'&&game.classList.contains('active')&&!game.inert;
  const busy=()=>!playing()||document.hidden||loading.visible||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing||
    isChatOpen()||game.classList.contains('console-open')||document.querySelector(
      '#side-panel.open,#evidence-overlay:not([hidden]),#mission-actions[open],#sabotage-panel:not(.hidden),.action-picker-overlay,#minigame-modal:not(.hidden),#game-exit-dialog:not(.hidden),#audio-settings-panel:not([hidden]),dialog[open]');
  const ui=document.createElement('div');
  ui.id='flight-controls';
  ui.innerHTML=`<button class="map-key" type="button" title="Station map (Tab)"><span></span><kbd>Tab</kbd></button>
    <button type="button" class="field-use" hidden></button>
    <div class="stick" aria-hidden="true"><i></i></div>
    <span class="flight-tip">WASD · Walk　 E · Use　 H · Controls</span>`;
  game.append(ui);
  const mapKey=ui.querySelector('.map-key'),prompt=ui.querySelector('.field-use'),stick=ui.querySelector('.stick');
  const help=document.createElement('dialog');
  help.id='flight-help';
  help.innerHTML=`<form method="dialog"><h2>Flight controls</h2>
    <p>Move with WASD, arrow keys, the stick or a click. Approach a lit doorway and press E, or tap the doorway to travel.</p>
    <div class="bindings">${Object.entries({E:'Use station or gate',V:'Cycle nearby actions',Tab:'Map / return to deck',T:'Missions',P:'Crew',Q:'Evidence',C:'Radio',R:'Report',F:'Role ability',Space:'Work / attack',H:'Actions',M:'Mute',Esc:'Close / menu'}).map(([k,v])=>`<span><kbd>${k}</kbd> ${v}</span>`).join('')}</div>
    <label><input type="checkbox" data-pref="leftHand"> Left-handed stick</label>
    <label><input type="checkbox" data-pref="showPad"> Always show stick</label>
    <label><input type="checkbox" data-pref="expanded"> Keep shortcuts visible</label>
    <label><input type="checkbox" data-pref="cinema"> Fade HUD while exploring</label>
    <label>Interaction key <select id="use-key"><option>E</option><option>G</option><option>X</option><option>Z</option></select></label>
    <label>Stick opacity <input type="range" min="25" max="100" data-pref="opacity"></label>
    <button class="btn btn-primary">Return</button></form>`;
  document.body.append(help);
  help.addEventListener('keydown',e=>e.stopPropagation());
  for(const input of help.querySelectorAll('input')){
    const name=input.dataset.pref;
    if(input.type==='checkbox')input.checked=read(name,'off')==='on';
    else input.value=read(name,'65');
    const apply=()=>{
      if(input.type==='checkbox')game.dataset[name]=input.checked?'on':'off';
      else game.style.setProperty('--stick-alpha',input.value/100);
    };
    input.oninput=()=>{apply();save(name,input.type==='checkbox'?game.dataset[name]:input.value)};
    apply();
  }
  const useKey=byId('use-key');
  useKey.value=['E','G','X','Z'].includes(read('use','E'))?read('use','E'):'E';
  function bindings(){
    const key=useKey.value;
    help.querySelector('kbd').textContent=key;
    help.querySelector('p').textContent='Move with WASD, arrow keys, the stick or a click. Approach a doorway and press '+key+', or tap the doorway to travel.';
    ui.querySelector('.flight-tip').textContent='WASD · Walk　 '+key+' · Use　 H · Actions';
    describe();
  }
  useKey.onchange=()=>{save('use',useKey.value);bindings()};
  bindings();
  const menu=byId('mission-command-menu');
  byId('btn-actions').title='Actions (H)';
  byId('btn-evidence').title='Evidence (Q)';
  function command(label,fn){
    const b=document.createElement('button');b.type='button';b.className='action-btn';
    b.textContent=label;b.onclick=fn;menu.append(b);return b;
  }
  command('Flight controls',()=>help.showModal());
  if(document.fullscreenEnabled){
    const full=command('Fullscreen',async()=>{
      try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
      catch{toast('Fullscreen unavailable in this window','info')}
    });
    document.addEventListener('fullscreenchange',()=>full.textContent=document.fullscreenElement?'Windowed':'Fullscreen');
  }

  const utilities=document.createElement('div');
  utilities.id='flight-shortcuts';
  for(const [key,fn] of [['Tasks',()=>toggleMissionPanel('tasks')],['Crew',()=>toggleMissionPanel('players')],['Evidence',toggleEvidence],['Chat',toggleChat]]){
    const b=document.createElement('button');b.textContent=key;b.onclick=()=>{closeCommandMenu(false);fn()};
    utilities.append(b);
  }
  menu.prepend(utilities);
  const toggleMap=()=>{
    if(!playing()||!G.isAlive||G.isMoving)return;
    stop();
    if(view.hidden)RoomExplorer.open();else RoomExplorer.close();
  };
  mapKey.onclick=toggleMap;
  function stop(){
    const moving=!!timer;
    clearInterval(timer);timer=0;keys.clear();pad=null;stickId=null;
    stick.firstChild.style.transform='';
    if(moving&&!view.hidden&&playing()&&!G.isMoving)RoomExplorer.steer({x:0,y:0});
  }
  function drive(){
    if(busy()||view.hidden||!G.isAlive||!socket.connected){stop();return}
    let x=pad?.x||0,y=pad?.y||0;
    for(const key of keys){x+=directions[key][0];y+=directions[key][1]}
    if(!x&&!y){
      if(timer){clearInterval(timer);timer=0;RoomExplorer.steer({x:0,y:0})}
      return;
    }
    RoomExplorer.steer({x,y});
    if(!timer)timer=setInterval(drive,116);
  }
  function describe(){
    prompt.hidden=!target;
    if(!target)return;
    const hint=useKey.value+' · '+target.label+(choices.length>1?'   /   V ↻':'');
    if(prompt.textContent!==hint)prompt.textContent=hint;
  }
  function cycle(){
    if(choices.length<2)return;
    chosen=choices[(choices.indexOf(target)+1)%choices.length];
    target=chosen;describe();
  }
  function interact(){
    if(busy()||view.hidden||!target||!target.button.isConnected)return;
    stop();target.button.click();
  }
  prompt.onclick=interact;
  function keydown(e){
    if(!playing()||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
      e.target.closest?.('input,textarea,select,[contenteditable=true],dialog'))return;
    const code=e.code;
    if(busy()){
      if(code==='KeyQ'&&byId('evidence-overlay').classList.contains('is-open')){
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat)closeEvidence();
        return;
      }
      if(byId('mission-actions').open&&code==='KeyH'){
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat)closeCommandMenu();
        return;
      }
      if(['KeyQ','KeyH','KeyT','KeyP','KeyC'].includes(code)&&e.repeat)e.stopImmediatePropagation();
      return;
    }
    if(code==='Tab'&&!e.shiftKey && (e.target===game||e.target===document.body||e.target.closest?.('.interior-walk-surface,.interior-person,.interior-object,.room-cell,.map-key,.field-use'))){
      e.preventDefault();if(!e.repeat)toggleMap();return;
    }
    if(view.hidden||!G.isAlive)return;
    if(Object.hasOwn(directions,code)){
      e.preventDefault();e.stopImmediatePropagation();
      if(!keys.has(code)){keys.add(code);drive()}
      return;
    }
    if(code==='Space'&&e.target.closest?.('button:not(.interior-walk-surface),summary'))return;
    const useRole=()=> {
      const btn={detective:'btn-inspect',medic:'btn-protect',janitor:'btn-clean',engineer:'btn-fix'}[G.variant]||
        (G.role==='parasite'?'btn-sabotage':'btn-camera');
      byId(btn)?.click();
    };
    const actions={KeyV:cycle,['Key'+useKey.value]:interact,KeyR:()=>byId('btn-report').click(),KeyF:useRole,
      Space:()=>G.role==='parasite'?byId('btn-kill').click():interact(),
      KeyH:toggleCommandMenu,KeyQ:toggleEvidence,KeyC:toggleChat,KeyT:()=>toggleMissionPanel('tasks'),
      KeyP:()=>toggleMissionPanel('players'),KeyM:toggleMute};
    if(!Object.hasOwn(actions,code))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat){stop();actions[code]()}
  }
  document.addEventListener('keydown',keydown,true);
  document.addEventListener('keyup',e=>{if(keys.delete(e.code))drive()},true);
  window.addEventListener('blur',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  socket.on('disconnect',stop);
  socket.on('move_started',stop);
  function aim(e){
    if(e.pointerId!==stickId)return;
    const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
    const distance=Math.hypot(x,y),factor=32/Math.max(32,distance);
    stick.firstChild.style.transform=`translate(${x*factor}px,${y*factor}px)`;
    if(distance<8){
      pad=null;
      if(timer){clearInterval(timer);timer=0;RoomExplorer.steer({x:0,y:0})}
    }else{pad={x:x/distance,y:y/distance};if(!timer)drive()}
  }
  stick.onpointerdown=e=>{
    if(stickId!==null||busy())return;
    stickId=e.pointerId;stick.setPointerCapture(stickId);aim(e);
  };
  stick.onpointermove=aim;
  stick.onpointercancel=stick.onlostpointercapture=stick.onpointerup=e=>{if(e.pointerId===stickId)stop()};
  function screen(id){
    stop();
    if(help.open)help.close();
    if(id!=='screen-game')travel(null);
    if(id==='screen-game')requestAnimationFrame(()=>{
      if(playing()&&G.isAlive&&view.hidden&&!G.isMoving)RoomExplorer.open();
    });
  }
  function mount(world,room){
    camera=null;chosen=null;choices=[];target=null;prompt.hidden=true;
    mapKey.firstChild.textContent=room==='Communications'?'Comms':room;
    mapKey.setAttribute('aria-label','Back to '+(G.map.name||'Station')+' map');
    world.style.transformOrigin='top left';
  }
  function resize(world){
    if(camera&&width===view.clientWidth&&height===view.clientHeight)return;
    width=view.clientWidth;height=view.clientHeight;
    if(!width||!height)return;
    scale=Math.max(1.06,Math.min(height/440,width/340),width/1390);
    world.style.setProperty('--room-scale','1');
    camera=null;
  }
  const clamp=(n,a,b)=>a>b?(a+b)/2:Math.max(a,Math.min(n,b));
  function frame(world,self,objects,button,now){
    if(!width||!height)return false;
    const focusX=clamp(self.x*scale,width/2-76*scale,1276*scale-width/2);
    const focusY=clamp((self.y-14)*scale,height/2-96*scale,696*scale-height/2);
    if(!camera)camera={x:focusX,y:focusY,time:now};
    const t=prefersReducedMotion()?1:1-Math.exp(-Math.max(1,now-camera.time)/72);
    camera.x+=(focusX-camera.x)*t;camera.y+=(focusY-camera.y)*t;camera.time=now;
    world.style.transform=`translate(${Math.round(width/2-camera.x)}px,${Math.round(height/2-camera.y)}px) scale(${scale})`;
    choices=[];
    const score=o=>RoomPaths.distance(self,o.point)-(o.action==='fix'?120:0);
    for(const o of objects.values()){
      if(o.body||o.button.disabled||!o.button.classList.contains('is-near'))continue;
      choices.push(o);
    }
    choices.sort((a,b)=>score(a)-score(b));
    if(!choices.includes(chosen))chosen=null;
    target=chosen||choices[0]||null;
    describe();
    if(button?.classList.contains('is-walking') && now>stepAt){
      stepAt=now+295;
      if(!document.hidden)sfx('footstep');
    }
    return Math.abs(camera.x-focusX)+Math.abs(camera.y-focusY)>.5;
  }
  // Only the local player's live assignments can be pinned.
  const guide=document.createElement('button');
  guide.className='flight-guide';guide.hidden=true;guide.type='button';
  guide.onclick=()=>toggleMissionPanel('tasks');
  ui.append(guide);
  let pinned=null;
  function tasks(panel){
    const pending=G.role==='human'&&G.isAlive?G.tasks.filter(t=>!t.isFake&&!G.completedTasks.includes(t.id)):[];
    const current=pending.find(t=>t.id===pinned?.id&&pinned.owner===G.playerId&&pinned.game===G.roomId);
    if(!current)pinned=null;
    guide.hidden=!current;
    if(current)guide.textContent='◆ '+current.room+' · '+current.name;
    if(!pending.length)return;
    const select=document.createElement('select');
    select.className='task-pin';select.setAttribute('aria-label','Pin objective');
    select.add(new Option('Pin objective · '+G.completedTasks.length+' / '+G.tasks.length+' complete',''));
    for(const t of pending)select.add(new Option(t.room+' · '+t.name,String(t.id),false,t===current));
    select.onchange=()=>{
      const next=pending[select.selectedIndex-1];
      pinned=next?{id:next.id,owner:G.playerId,game:G.roomId}:null;
      guide.hidden=!next;
      if(next)guide.textContent='◆ '+next.room+' · '+next.name;
      RoomExplorer.render();
    };
    panel.append(select);
  }
  function mark(objects,room){
    // Use public room links only. Occupants and hidden events never affect guidance.
    let key='';
    if(!guide.hidden&&pinned&&pinned.owner===G.playerId&&pinned.game===G.roomId){
      const task=G.tasks.find(t=>t.id===pinned.id);
      if(task?.room===room)key='task:'+task.id;
      else if(task){
        const queue=[[room,'']],seen=new Set([room]);
        for(const [from,first] of queue){
          if(from===task.room){key='exit:'+first;break}
          for(const next of G.map.adjacency[from]||[]){
            if(seen.has(next)||G.doors[next])continue;
            seen.add(next);queue.push([next,first||next]);
          }
        }
      }
    }
    for(const [id,o] of objects)o.button.classList.toggle('guided',key===id&&!o.button.disabled);
  }
  const passage=document.createElement('div');
  passage.id='flight-passage';passage.hidden=true;passage.setAttribute('role','status');
  passage.innerHTML='<div class="tunnel"></div><div class="crossing"></div><strong></strong>';
  game.append(passage);
  function travel(route){
    passage.hidden=!route||view.hidden||!playing();
    if(passage.hidden)return;
    passage.querySelector('strong').textContent=route.from+'  →  '+route.to;
    const avatar=view.querySelector('.is-self .flight-suit');
    passage.querySelector('.crossing').replaceChildren(...(avatar?[avatar.cloneNode(true)]:[]));
    passage.style.setProperty('--duration',route.duration+'ms');
  }
  socket.on('disconnect',()=>travel(null));
  return {mount,screen,resize,frame,stop,tasks,mark,travel};
})();
