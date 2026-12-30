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
  let bounds,choices=[],chosen=null;
  let pad=null,timer=0,stickId=null,target=null,scale=1,camera=null,width,height,stepAt=0,stride=0,camSig='';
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
    <p>Walk with WASD, arrow keys or the touch stick. Press E when in reach of a station or doorway.</p>
    <div class="bindings">${Object.entries({E:'Use station or gate',V:'Cycle nearby actions',Tab:'Map / return to deck',T:'Missions',P:'Crew',Q:'Evidence',C:'Radio',R:'Report',F:'Role ability',Space:'Work / attack',H:'Actions',M:'Mute',Esc:'Close / menu'}).map(([k,v])=>`<span><kbd${k==='E'?' data-binding="use"':k==='Tab'?' data-binding="mapKey"':''}>${k}</kbd> ${v}</span>`).join('')}</div>
    <label><input type="checkbox" data-pref="leftHand"> Left-handed stick</label>
    <label><input type="checkbox" data-pref="showPad"> Always show stick</label>
    <label><input type="checkbox" data-pref="expanded"> Keep shortcuts visible</label>
    <label><input type="checkbox" data-pref="cinema"> Fade HUD while exploring</label>
    <label>Interaction key <select id="use-key"><option>E</option><option>G</option><option>X</option><option>Z</option></select></label>
    <label>Camera <select id="lens-mode"><option value="1">Follow</option><option value="0.84">Wide</option><option value="1.15">Close</option><option value="manual">Manual</option></select></label>
    <label class="flight-range-row"><span>Zoom</span><input type="range" min="84" max="135" id="manual-zoom"><output id="zoom-value"></output></label>
    <button class="btn btn-ghost" type="button" id="reset-camera">Center on crew</button>
    <label>Stick size <select id="stick-size"><option value="94">Small</option><option value="114">Medium</option><option value="136">Large</option></select></label>
    <label class="flight-range-row"><span>Stick opacity</span><input type="range" min="25" max="100" data-pref="opacity"><output id="opacity-value"></output></label>
    <button class="btn btn-primary">Return</button></form>`;
  document.body.append(help);
  help.addEventListener('keydown',e=>e.stopPropagation());
  for(const input of help.querySelectorAll('input[data-pref]')){
    const name=input.dataset.pref;
    if(input.type==='checkbox')input.checked=read(name,'off')==='on';
    else input.value=read(name,'65');
    const apply=()=>{
      if(input.type==='checkbox')game.dataset[name]=input.checked?'on':'off';
      else{
        game.style.setProperty('--stick-alpha',input.value/100);
        const out=byId('opacity-value');
        if(out)out.textContent=input.value+'%';
      }
    };
    input.oninput=()=>{apply();save(name,input.type==='checkbox'?game.dataset[name]:input.value)};
    apply();
  }
  const size=byId('stick-size');
  size.value=['94','114','136'].includes(read('size','114'))?read('size','114'):'114';
  function fitStick(){stick.style.width=stick.style.height='min('+size.value+'px,29dvh)'}
  size.onchange=()=>{save('size',size.value);fitStick()};fitStick();
  const LENS_MODES=['1','0.84','1.15','manual'];
  const clampZoom=value=>{const n=Math.round(Number(value));return Number.isFinite(n)?Math.max(84,Math.min(135,n)):100};
  const lens=byId('lens-mode');
  const storedLens=read('lens','1');
  lens.value=LENS_MODES.includes(storedLens)?storedLens:'1';
  const zoom=byId('manual-zoom');
  let manualZoom=clampZoom(read('zoom','100'));
  const factor=()=>lens.value==='manual'?manualZoom/100:Number(lens.value);
  const syncLensUI=()=>{
    const pct=Math.round(factor()*100);
    zoom.value=String(pct);
    byId('zoom-value').textContent=pct+'%';
  };
  const refreshCamera=(recenter=false)=>{
    if(recenter)camera=null;
    width=0;
    window.RoomExplorer?.reposition?.();
  };
  lens.onchange=()=>{
    if(!LENS_MODES.includes(lens.value))lens.value='1';
    save('lens',lens.value);
    syncLensUI();
    refreshCamera(false);
  };
  zoom.oninput=()=>{
    manualZoom=clampZoom(zoom.value);
    zoom.value=String(manualZoom);
    save('zoom',String(manualZoom));
    if(lens.value!=='manual'){lens.value='manual';save('lens','manual')}
    syncLensUI();
    refreshCamera(false);
  };
  byId('reset-camera').onclick=()=>refreshCamera(true);
  syncLensUI();
  const useKey=byId('use-key');
  useKey.value=['E','G','X','Z'].includes(read('use','E'))?read('use','E'):'E';
  function bindings(){
    const key=useKey.value;
    const useBadge=help.querySelector('kbd[data-binding="use"]')||help.querySelector('kbd');
    if(useBadge)useBadge.textContent=key;
    help.querySelector('p').textContent='Walk with WASD, arrow keys or the touch stick. Press '+key+' when in reach of a station or doorway.';
    ui.querySelector('.flight-tip').textContent='WASD · Walk　 '+key+' · Use　 H · Actions';
    describe();
  }
  useKey.onchange=()=>{save('use',useKey.value);bindings()};
  bindings();
  const menu=byId('mission-command-menu');
  const pauseUtils=byId('pause-utils')||menu;
  byId('btn-actions').title='Actions (H)';
  byId('btn-evidence').title='Evidence (Q)';
  function command(label,fn,host=pauseUtils){
    const b=document.createElement('button');b.type='button';b.className='action-btn';
    b.textContent=label;b.onclick=fn;host.append(b);return b;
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
    if(prompt.hidden!==!target)prompt.hidden=!target;
    if(!target)return;
    const hint=useKey.value+' · '+target.label+(choices.length>1?'   /   '+(window.flightKey?.('V')||'V')+' ↻':'');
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
    const prefs=document.documentElement.dataset;
    if(prefs.letters==='off'&&e.code.startsWith('Key'))return;
    const code=window.flightCode?.(e.code)??e.code;
    if(!passage.hidden&&!isChatOpen()&&!document.querySelector('dialog[open],#side-panel.open,#evidence-overlay:not([hidden]),#mission-actions[open]')){
      const action={KeyW:'north',ArrowUp:'north',KeyS:'south',ArrowDown:'south',KeyA:'return',ArrowLeft:'return'}[code];
      if(action){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)steerCabin(action);return}
    }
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
    if(code===(prefs.mapKey||'Tab')&&!e.shiftKey && (e.target===game||e.target===document.body||e.target.closest?.('.interior-walk-surface,.interior-person,.interior-object,.room-cell,.map-key,.field-use'))){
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
  document.addEventListener('keyup',e=>{if(keys.delete(window.flightCode?.(e.code)??e.code))drive()},true);
  window.addEventListener('blur',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  socket.on('disconnect',stop);
  socket.on('phase_changed',stop);
  document.addEventListener('focusin',()=>{if(timer&&busy())stop()});
  socket.on('move_started',stop);
  function aim(e){
    if(e.pointerId!==stickId)return;
    const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
    const radius=Math.max(16,(r.width-47)/2),distance=Math.hypot(x,y),factor=radius/Math.max(radius,distance);
    stick.firstChild.style.transform=`translate(${x*factor}px,${y*factor}px)`;
    if(distance<Number(document.documentElement.dataset.sensitivity||8)){
      pad=null;
      if(timer){clearInterval(timer);timer=0;RoomExplorer.steer({x:0,y:0})}
    }else{pad={x:x/distance,y:y/distance};if(!timer)drive()}
  }
  stick.onpointerdown=e=>{
    if(e.pointerType==='mouse'||stickId!==null||busy())return;
    stickId=e.pointerId;stick.setPointerCapture(stickId);aim(e);
  };
  stick.onpointermove=aim;
  stick.onpointercancel=stick.onlostpointercapture=stick.onpointerup=e=>{if(e.pointerId===stickId)stop()};
  function screen(id){
    stop();
    if(help.open)help.close();
    if(id!=='screen-game')travel(null);
    if(id==='screen-game')requestAnimationFrame(()=>{
      if(playing()&&G.isMoving)travel(G.movementRoute);
      if(playing()&&G.isAlive&&view.hidden&&!G.isMoving)RoomExplorer.open();
    });
  }
  function mount(world,room,scene){
    bounds=scene.bounds;
    if(['localhost','127.0.0.1'].includes(location.hostname)&&new URLSearchParams(location.search).get('geometry')==='1'){
      const overlay=document.createElement('div');
      overlay.className='flight-geometry';
      for(const {x,y,w,h} of scene.equipment){
        const edge=document.createElement('i');
        edge.style.cssText=`position:absolute;inset:${y}px auto auto ${x}px;width:${w}px;height:${h}px;outline:1px solid lime`;
        overlay.append(edge);
      }
      world.append(overlay);
    }
    camera=null;chosen=null;choices=[];target=null;prompt.hidden=true;camSig='';
    mapKey.firstChild.textContent=room==='Communications'?'Comms':room;
    mapKey.setAttribute('aria-label','Back to '+(G.map.name||'Station')+' map');
    world.style.transformOrigin='top left';
  }
  function resize(world){
    if(!world||!bounds)return;
    const nextW=view.clientWidth,nextH=view.clientHeight;
    if(camera&&width===nextW&&height===nextH)return;
    width=nextW;height=nextH;
    if(!width||!height)return;
    const span=bounds.right-bounds.left+288,depth=bounds.bottom-bounds.top+340;
    scale=Math.max(.92,width/span,height/depth,Math.min(height/444,width/338)*factor());
    world.style.setProperty('--room-scale','1');
  }
  const clamp=(n,a,b)=>a>b?(a+b)/2:Math.max(a,Math.min(n,b));
  function frame(world,self,objects,button,now){
    if(!width||!height)return false;
    const reduced=prefersReducedMotion();
    const wx=self.x,wy=self.y-14;
    const axis=(value,center,velocity,size,low,high,margin)=>{
      const dead=reduced?0:Math.min(22,(size*.045)/scale);
      const aim=reduced?value:value+velocity;
      const half=size/(2*scale);
      return clamp(clamp(center,aim-dead,aim+dead),low-margin+half,high+margin-half);
    };
    if(!camera){
      const initX=axis(wx,wx,0,width,bounds.left,bounds.right,144);
      const initY=axis(wy,wy,0,height,bounds.top,bounds.bottom,170);
      camera={x:initX,y:initY,px:wx,py:wy,time:now,dx:0,dy:0};
    }
    const travelDistance=Math.hypot(wx-camera.px,wy-camera.py);
    if(travelDistance<40)stride+=travelDistance;
    const dt=clamp(now-camera.time,1,80),smooth=1-Math.exp(-dt/105);
    const follow=(v,delta)=>v+(clamp(delta*82/dt,-23,23)-v)*smooth;
    camera.dx=follow(camera.dx,wx-camera.px);
    camera.dy=follow(camera.dy,wy-camera.py);
    camera.px=wx;camera.py=wy;
    const focusX=axis(wx,camera.x,camera.dx,width,bounds.left,bounds.right,144);
    const focusY=axis(wy,camera.y,camera.dy,height,bounds.top,bounds.bottom,170);
    const t=reduced?1:1-Math.exp(-dt/50);
    camera.x+=(focusX-camera.x)*t;camera.y+=(focusY-camera.y)*t;
    const halfW=width/(2*scale),halfH=height/(2*scale);
    camera.x=clamp(camera.x,bounds.left-144+halfW,bounds.right+144-halfW);
    camera.y=clamp(camera.y,bounds.top-170+halfH,bounds.bottom+170-halfH);
    camera.time=now;
    // Preserve subpixel travel. Snap only at rest to keep idle pixels crisp.
    const resting=travelDistance<.01&&Math.abs(camera.x-focusX)+Math.abs(camera.y-focusY)<.5/scale;
    const snap=n=>resting?Math.round(n*devicePixelRatio)/devicePixelRatio:n;
    world.style.transform=`translate3d(${snap(width/2-camera.x*scale)}px,${snap(height/2-camera.y*scale)}px,0) scale(${scale})`;
    // Feed the camera offset to viewport glass so the exterior holds world-consistent parallax.
    const camX=clamp((camera.x-(bounds.left+bounds.right)/2)/((bounds.right-bounds.left)/2||1),-1,1);
    const camY=clamp((camera.y-(bounds.top+bounds.bottom)/2)/((bounds.bottom-bounds.top)/2||1),-1,1);
    const camKey=camX.toFixed(2)+','+camY.toFixed(2);
    if(camKey!==camSig){
      camSig=camKey;
      const glass=world.querySelector('.ambient-layer');
      if(glass){glass.style.setProperty('--cam-x',camX.toFixed(3));glass.style.setProperty('--cam-y',camY.toFixed(3))}
    }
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
    updateGuide(self,objects);
    if(stride>=44&&travelDistance>0&&now>stepAt){
      stride=0;
      stepAt=now+155;
      if(!document.hidden)sfx('footstep');
    }
    return (!reduced&&Math.abs(camera.dx)+Math.abs(camera.dy)>.4/scale)||Math.abs(camera.x-focusX)+Math.abs(camera.y-focusY)>.5/scale;
  }
  // Only the local player's live assignments can be pinned.
  const guide=document.createElement('button');
  guide.className='flight-guide';guide.hidden=true;guide.type='button';
  guide.onclick=()=>toggleMissionPanel('tasks');
  ui.append(guide);
  const revealTouch=()=>{if(game.dataset.touch!=='on')game.dataset.touch='on'};
  window.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')revealTouch()},{passive:true});
  window.addEventListener('touchstart',revealTouch,{passive:true,once:true});
  let pinned=null,guideKey='';
  function updateGuide(self,objects){
    if(guide.hidden||!pinned||pinned.owner!==G.playerId||pinned.game!==G.roomId)return;
    const task=G.tasks.find(t=>t.id===pinned.id);
    if(!task)return;
    const targetObj=guideKey?objects.get(guideKey):null;
    let text='◆ '+task.room+' · '+task.name;
    if(targetObj){
      if(task.room===G.currentRoom&&targetObj.button.classList.contains('is-near'))text+=' · In reach';
      else{
        const info=window.RoomExplorer?.bearing?.(self,targetObj.point);
        if(task.room!==G.currentRoom){
          const gate=guideKey.slice('exit:'.length);
          text+=' → '+(gate==='Communications'?'Comms':gate);
        }
        if(info&&info.dist>0)text+=' · '+info.text;
      }
    }
    if(guide.textContent!==text)guide.textContent=text;
  }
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
        const first=window.nextGate?.(task.room);
        if(first)key='exit:'+first;
      }
    }
    guideKey=key;
    for(const [id,o] of objects)o.button.classList.toggle('guided',key===id&&!o.button.disabled);
  }
  const passage=document.createElement('div');
  passage.id='flight-passage';passage.hidden=true;passage.setAttribute('role','status');
  passage.innerHTML=`<div class="tunnel"><i></i><i></i><i></i><i></i></div><div class="pad-track"></div><div class="crossing"></div>
    <strong></strong><div class="cabin-controls"><button data-turn="north">W ↑</button><button data-turn="return">A · Return</button><button data-turn="south">S ↓</button></div>`;
  game.append(passage);
  let cabinFrame,cabinPad;
  const rider=passage.querySelector('.crossing'),status=passage.querySelector('strong');
  const back=passage.querySelector('[data-turn=return]');
  function steerCabin(action){
    const passageId=G.movementRoute?.passageId;
    if(!passageId||!socket.connected||passage.hidden||!playing())return;
    socket.emit('passage_input',{playerId:G.playerId,roomId:G.roomId,passageId,action});
  }
  for(const button of passage.querySelectorAll('button'))button.onclick=()=>steerCabin(button.dataset.turn);
  function travel(route){
    cancelAnimationFrame(cabinFrame);
    passage.hidden=!route||!playing();
    if(passage.hidden)return;
    const avatar=view.querySelector('.is-self .flight-suit');
    if(avatar)rider.replaceChildren(avatar.cloneNode(true));
    else if(!rider.childElementCount)rider.textContent='◆';
    passage.classList.toggle('automatic',!route.passageId);
    passage.classList.toggle('ring-link',G.map.id==='outpost_ring');
    passage.querySelector('.tunnel').dataset.destination=String(1+(G.map.rooms||Object.keys(G.map.adjacency)).indexOf(route.to)).padStart(2,'0');
    cabinPad=Number(route.pad)||0;
    passage.style.setProperty('--pad',cabinPad);
    function draw(){
      if(route!==G.movementRoute||passage.hidden)return;
      const t=clamp((Date.now()-route.startedAt)/route.duration,0,1);
      const u=route.turnAt==null?t:route.turnAt*(1-t)/(1-route.turnAt);
      rider.style.left=(5+90*u)+'%';
      rider.style.top=`calc(50% + ${route.lane||0} * var(--lane))`;
      back.disabled=t>=.7||route.turnAt!=null;
      passage.classList.toggle('docking',t>.76);
      for(const b of passage.querySelectorAll('[data-turn]:not([data-turn=return])'))b.disabled=route.turnAt!=null||t>=1;
      const label=route.turnAt!=null?'Returning · '+route.from:
        route.from+' → '+route.to+(!route.passageId?'':route.charged?' · Boost −1s':t>.62?' · Docking':(' · '+(route.pad<0?'↑ W':'↓ S')+' for boost'));
      if(status.textContent!==label)status.textContent=label;
      // Porthole exterior pans with cabin travel and tilts with the steering pad.
      const padNow=Number(route.pad)||0;
      if(padNow!==cabinPad){cabinPad=padNow;passage.style.setProperty('--pad',padNow)}
      passage.style.setProperty('--travel',u.toFixed(4));
      if(t<1)cabinFrame=requestAnimationFrame(draw);
    }
    draw();
  }
  socket.on('passage_changed',data=>{
    if(data.passageId===G.movementRoute?.passageId&&data.charged&&!G.movementRoute.charged)sfx('patch');
    if(data.passageId&&data.passageId===G.movementRoute?.passageId)Object.assign(G.movementRoute,data);
  });
  socket.on('disconnect',()=>travel(null));
  function controller(value){
    if(stickId!==null)return;
    if(value&&(busy()||view.hidden||!G.isAlive))value=null;
    if(!value&&!pad)return;
    pad=value;
    if(!value||!timer)drive();
  }
  function viewportRect(margin=48){
    if(!camera||!width||!height||!scale)return null;
    const hw=width/(2*scale)+margin,hh=height/(2*scale)+margin;
    return {left:camera.x-hw,top:camera.y-hh,right:camera.x+hw,bottom:camera.y+hh};
  }
  return {mount,screen,resize,frame,stop,tasks,mark,travel,controller,viewportRect};
})();
