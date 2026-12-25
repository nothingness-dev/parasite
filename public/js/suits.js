// Public cosmetic recipes are independent of roles. The lobby is authoritative.
window.Suits = (() => {
  const slots = {
    Helmet:['Survey','Rivet','Rescue','Pathfinder','Foundry','Twin fin'],
    Visor:['Ice','Mirror','Solar','Cobalt','Fracture','Guard'],
    Pack:['Oxygen','Sample case','Utility','Cell','Relay'],
    Mark:['Signal','Bars','Orbit','Chevron','Cross','07']
  };
  const valid = value => typeof value === 'string' && /^[0-5][0-5][0-4][0-5]$/.test(value);
  let look = '0000';
  try { const saved = localStorage.getItem('parasite_suit'); if (valid(saved)) look = saved; } catch {}
  const member = () => G.players.find(p=>p.id===G.playerId);
  const aboard = () => Boolean(G.roomId && member() && G.phase==='lobby');
  const current = () => aboard() && valid(member().look) ? member().look : look;
  const color = () => aboard() ? playerColorById(G.playerId) : '#6cebd6';
  const seat = () => aboard() ? member().crewSeat : undefined;
  const draw = (tint, recipe, crewSeat) => window.crewSprite?.(tint, valid(recipe)?recipe:'0000', crewSeat) || '';
  // Public, deterministic phase offset so idle breathing never moves crews in lockstep.
  function idleDelay(id, crewSeat) {
    const source = String(id ?? '') + '|' + String(Number.isFinite(Number(crewSeat)) ? Number(crewSeat) : 0);
    let hash = 2166136261;
    for (let i = 0; i < source.length; i++) { hash ^= source.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return '-' + (((hash >>> 0) % 3600) / 1000).toFixed(3) + 's';
  }
  function reducedMotion(){
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.still === 'on' || document.documentElement.dataset.lowFx === 'on' ||
      document.documentElement.dataset.moving === 'off' || !!window.ParasiteAudio?.prefersReducedMotion?.() ||
      !!window.ParasiteAudio?.isReducedAudio?.();
  }
  function mount(){
    const dialog=document.createElement('dialog');
    dialog.id='suit-locker';
    dialog.addEventListener('keydown',event=>event.stopPropagation());
    dialog.setAttribute('aria-labelledby','suit-label');
    dialog.innerHTML=`<form method="dialog">
      <header class="locker-header"><div class="station-line">FLIGHT DECK / EQUIPMENT</div><h2 id="suit-label">Suit locker</h2><p class="locker-identity"></p></header>
      <div class="locker-workbench">
        <section class="locker-display" aria-label="Suit inspection">
          <div class="turntable" data-facing="front"></div>
          <div class="locker-views" role="group" aria-label="Facing">
            ${['Front','Left','Back','Right'].map(dir=>`<button type="button" class="btn" data-view="${dir.toLowerCase()}" aria-pressed="${dir==='Front'}">${dir}</button>`).join('')}
          </div>
          <div class="locker-tools" role="group" aria-label="Lighting and motion">
            <label>Lighting<select id="suit-light"><option value="normal">Normal</option><option value="alarm">Emergency</option><option value="dark">Low light</option></select></label>
            <button type="button" id="suit-walk" class="btn" aria-pressed="false">Walk</button>
          </div>
        </section>
        <section class="locker-options" aria-label="Equipment">
          ${Object.entries(slots).map(([name,items],i)=>`<label class="locker-item"><span>${name}</span><select data-slot="${i}">${items.map((item,j)=>`<option value="${j}">${item}</option>`).join('')}</select><span class="locker-part" aria-hidden="true"></span></label>`).join('')}
          <div class="locker-slots"><label>Preset<select id="suit-preset"><option>1</option><option>2</option><option>3</option></select></label>
          <button type="button" class="btn" id="store-kit">Store</button>
          <button type="button" class="btn" id="recall-kit">Recall</button></div>
        </section>
      </div>
      <output role="status" aria-live="polite"></output>
      <footer class="locker-actions"><button type="button" class="btn btn-ghost" id="reset-kit">Reset</button><button class="btn btn-ghost" value="cancel">Cancel</button><button class="btn btn-primary" value="save">Equip suit</button></footer></form>`;
    document.body.append(dialog);
    const controls=Array.from(dialog.querySelectorAll('select[data-slot]'));
    const recipe=()=>controls.map(c=>c.value).join('');
    const table=dialog.querySelector('.turntable');
    const notice=dialog.querySelector('output');
    let viewDir='front';
    // One full 96px gait cycle per leg keeps steps 0..3 visible inside the turntable.
    const WALK_RANGE=48, WALK_SPEED=48, WALK_STEP=24, WALK_CYCLE=96;
    const walk={on:false,raf:0,last:0,dir:1,offset:0,stride:0,step:0};
    const walkButton=dialog.querySelector('#suit-walk');
    function setWalkStep(step){
      if(walk.step===step)return;
      walk.step=step;table.dataset.step=String(step);
    }
    function applyWalkOffset(){table.style.setProperty('--preview-x',Math.round(walk.offset)+'px');}
    function resetWalkPhase(){
      if(!walk.on)return;
      walk.offset=viewDir==='left'?WALK_RANGE:-WALK_RANGE;
      walk.dir=viewDir==='left'?-1:1;
      walk.stride=0;walk.last=0;
      setWalkStep(0);applyWalkOffset();
    }
    function tickWalk(now){
      if(!walk.on)return;
      if(!walk.last)walk.last=now;
      const dt=Math.min(64,Math.max(0,now-walk.last))/1000;
      walk.last=now;
      if(dt>0){
        const distance=WALK_SPEED*dt;
        walk.offset+=walk.dir*distance;
        if(walk.offset>=WALK_RANGE){walk.offset=WALK_RANGE;walk.dir=-1;walk.stride=0;setWalkStep(0);if(table.dataset.facing==='side')table.classList.add('faces-left');}
        else if(walk.offset<=-WALK_RANGE){walk.offset=-WALK_RANGE;walk.dir=1;walk.stride=0;setWalkStep(0);if(table.dataset.facing==='side')table.classList.remove('faces-left');}
        applyWalkOffset();
        walk.stride=(walk.stride+distance)%WALK_CYCLE;
        setWalkStep(Math.floor((walk.stride+1e-3)/WALK_STEP)%4);
      }
      walk.raf=requestAnimationFrame(tickWalk);
    }
    function stopWalk(){
      walk.on=false;cancelAnimationFrame(walk.raf);walk.raf=0;walk.last=0;walk.offset=0;walk.stride=0;walk.step=0;
      table.classList.remove('is-walking');table.dataset.step='0';table.style.removeProperty('--preview-x');
      table.classList.toggle('faces-left',viewDir==='left');
      walkButton?.setAttribute('aria-pressed','false');
    }
    function startWalk(){
      if(walk.on)return;
      walk.on=true;table.classList.add('is-walking');walkButton?.setAttribute('aria-pressed','true');
      if(reducedMotion()){
        table.style.removeProperty('--preview-x');table.dataset.step='1';walk.step=1;
        return;
      }
      walk.step=0;table.dataset.step='0';resetWalkPhase();
      walk.raf=requestAnimationFrame(tickWalk);
    }
    const setDraft=value=>{controls.forEach((c,i)=>c.value=value[i]);preview();};
    function preview(){
      const sprite=draw(color(),recipe(),seat());
      table.style.setProperty('--idle-delay',idleDelay(recipe(),seat()??0));
      table.innerHTML=sprite+'<span class="deck-scale" title="Gameplay scale">'+sprite+'<small>Deck scale</small></span>';
      for(const [i,select] of controls.entries()){
        const thumb=select.nextElementSibling;thumb.innerHTML=sprite;
        const icon=thumb.querySelector('svg');
        icon?.setAttribute('viewBox',['2 0 36 30','8 10 26 18','8 20 24 24','12 22 17 15'][i]);
        if(i===2)thumb.dataset.facing='back';
      }
      dialog.querySelector('.locker-identity').textContent=aboard() ? 'Crew '+String((seat()??0)+1).padStart(2,'0')+' · Assigned color' : 'Preview color · Crew color assigned on boarding';
    }
    function facing(dir){
      viewDir=dir;
      table.dataset.facing=dir==='left'||dir==='right'?'side':dir;
      table.classList.toggle('faces-left',dir==='left');
      dialog.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===dir)));
      if(walk.on){
        if(reducedMotion()){table.style.removeProperty('--preview-x');table.dataset.step='1';walk.step=1;}
        else resetWalkPhase();
      }
    }
    dialog.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>facing(b.dataset.view));
    dialog.querySelector('#suit-light').onchange=e=>{table.dataset.light=e.target.value;};
    walkButton.onclick=()=>{if(walk.on)stopWalk();else startWalk();};
    window.addEventListener('resize',()=>{if(walk.on&&!reducedMotion())resetWalkPhase();});
    dialog.querySelector('#reset-kit').onclick=()=>{setDraft('0000');notice.textContent='Default draft. Equip to apply.';};
    const slot=()=> 'parasite_kit_'+dialog.querySelector('#suit-preset').value;
    dialog.querySelector('#store-kit').onclick=()=>{
      try{localStorage.setItem(slot(),recipe());notice.textContent='Preset stored.'}catch{notice.textContent='Storage unavailable.'}
    };
    dialog.querySelector('#recall-kit').onclick=()=>{
      try{const saved=localStorage.getItem(slot());if(!valid(saved)){notice.textContent='Empty or invalid preset.';return;}setDraft(saved);notice.textContent='Draft loaded.';}
      catch{notice.textContent='Storage unavailable.'}
    };
    controls.forEach(c=>c.addEventListener('change',preview));
    const launcher=document.createElement('button');
    launcher.type='button';launcher.className='locker-launch';launcher.setAttribute('aria-haspopup','dialog');
    let pending=false, request=null, timer=0, serial=0;
    const label=()=>launcher.innerHTML=draw(color(),current(),seat())+'Suit';
    function equipped(value){
      look=value;
      try{localStorage.setItem('parasite_suit',look)}catch{}
      label();document.dispatchEvent(new Event('crew-suit-changed'));
    }
    function open(){
      if(dialog.open||pending)return;
      notice.textContent='';stopWalk();facing('front');table.dataset.light='normal';dialog.querySelector('#suit-light').value='normal';
      setDraft(current());dialog.returnValue='';dialog.showModal();
    }
    function unlock(){clearTimeout(timer);request=null;pending=false;dialog.querySelectorAll('button,select').forEach(el=>el.disabled=false);}
    dialog.querySelector('form').addEventListener('submit',e=>{
      if(e.submitter?.value!=='save')return;
      e.preventDefault();if(pending||!valid(recipe()))return;
      const next=recipe();
      if(!aboard()){equipped(next);dialog.close('save');return;}
      if(!socket.connected){notice.textContent='Reconnect before equipping.';return;}
      const roomId=G.roomId,playerId=G.playerId;
      pending=true;dialog.querySelectorAll('button,select').forEach(el=>el.disabled=true);
      notice.textContent='Applying suit…';
      const requestId='suit-'+Date.now()+'-'+(++serial);
      request={roomId,playerId,requestId};
      timer=setTimeout(()=>{unlock();notice.textContent='No confirmation. Reopen to check your equipped suit.';},6000);
      socket.emit('assembly_suit',{roomId,playerId,look:next,expectedLook:current(),requestId});
    });
    socket.on('suit_equipped',result=>{
      if(!request||result?.requestId!==request.requestId)return;
      const {roomId,playerId}=request;unlock();
      if(G.roomId!==roomId||G.playerId!==playerId||G.phase!=='lobby'){if(dialog.open)dialog.close();return;}
      if(!result.ok||!valid(result.look)){notice.textContent=result.message||'Suit rejected.';return;}
      equipped(result.look);dialog.close('save');sfx('toggle');
    });
    socket.on('disconnect',()=>{stopWalk();if(pending){unlock();notice.textContent='Connection lost. Reopen after reconnecting.';}});
    dialog.addEventListener('cancel',e=>{if(pending)e.preventDefault();});
    dialog.addEventListener('close',()=>{stopWalk();facing('front');});
    launcher.onclick=open;
    document.addEventListener('crew-sprite-ready',()=>{label();if(dialog.open)preview();},{once:true});
    document.addEventListener('crew-roster-rendered',()=>{label();if(dialog.open&&!pending)preview();});
    document.querySelector('#landing-audio .link-state').after(launcher);
    const lobbyLauncher=launcher.cloneNode(true);lobbyLauncher.onclick=open;
    lobbyLauncher.id='lobby-suit';lobbyLauncher.textContent='Suit';
    document.querySelector('#crew-ready').after(lobbyLauncher);
    label();
  }
  mount();
  return {draw,color,seat,idleDelay,reducedMotion,get look(){return current()}};
})();
