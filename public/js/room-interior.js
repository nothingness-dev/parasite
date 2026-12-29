(() => {
  const P = window.RoomPaths;
  const {WORLD} = P;
  const roomViewBox = `0 0 ${WORLD.width} ${WORLD.height}`;
  const screen = document.getElementById('screen-game');
  const map = document.getElementById('station-map');
  const actionDock = document.getElementById('action-controls');
  const desktopLayout = window.matchMedia('(min-width: 769px)');
  const hudLeft = screen.querySelector('.hud-left');
  const stage = screen.querySelector('.mission-stage');
  const stageHeader = stage.querySelector('.stage-head');
  const stationTitle = document.getElementById('station-map-title');
  const roomHeader = stageHeader.querySelector('.interior-heading');
  const roomTitle = document.getElementById('interior-room-title');
  const back = roomHeader.querySelector('button');
  const backLabel = back.querySelector('span');
  const walkHint = document.createElement('span');
  walkHint.className = 'interior-hint';
  walkHint.setAttribute('role', 'status');
  const view = document.createElement('section');
  view.id = 'room-interior'; view.hidden = true;
  view.setAttribute('aria-labelledby', roomTitle.id); screen.append(view);
  back.addEventListener('click', () => close());
  const motions = new Map(), authoritative = new Map(), actors = new Map();
  const objects=new Map();
  let housings=[],cullItems=[],veil=null;
  function setVeilVisible(show){
    if(!veil)return;
    if(show){veil.removeAttribute('hidden');veil.style.display='block';}
    else{veil.setAttribute('hidden','');veil.style.display='none';}
  }
  let selectedPlayer=null,selectedBody=null,context,queuedAction=null,actionSignature='';
  let open = false, suspended = false, room = '', scene, world, floor, hit, goalMark;
  let frame = 0, request = 0, latestRequest = '', pendingTimer, dispatchTimer, lastDispatch = 0;
  const nameOf = name => name === 'Communications' ? 'Comms' : name;
  const reduced = () => prefersReducedMotion();
  const clockNow = () => performance.timeOrigin + performance.now();
  const GAIT_STEP=24, GAIT_CYCLE=96, GAIT_JUMP=40, GAIT_JUMP_SPEED=.8, GAIT_EPS=.02, GAIT_GRACE=60, FACING_DWELL=70;
  let interactTimer=0;

  function clearActorAction(button){
    if(!button)return;
    button.classList.remove('is-repairing','is-acting');
    if(button.dataset.action)delete button.dataset.action;
  }
  function resetGait(button,keepPoint=false){
    if(!button)return;
    button.stride=0;button.stepIndex=0;button.driveX=0;button.driveY=0;button.wasWalking=false;button.movingUntil=0;button.stepDirty=false;
    if(!keepPoint){button.lastPoint=null;button.lastSampleAt=0;}
    if(button.dataset.step!=='0')button.dataset.step='0';
    if(button.classList.contains('is-walking'))button.classList.remove('is-walking');
    if(button.lookX!=='0px'){button.lookX='0px';button.style.setProperty('--look-x','0px');}
    const facing=button.facing||button.dataset.facing||'front';
    button.facing=facing;
    if(button.dataset.facing!==facing)button.dataset.facing=facing;
    if(facing==='side'){
      const left=!!button.sideLeft;
      if(button.classList.contains('faces-left')!==left)button.classList.toggle('faces-left',left);
    }else if(button.classList.contains('faces-left'))button.classList.remove('faces-left');
  }
  function resetActorAnimation(button,{clearAction=false,clearFacing=false}={}){
    if(!button)return;
    resetGait(button);
    if(clearAction)clearActorAction(button);
    if(clearFacing){
      button.facing='front';button.sideLeft=false;button.dataset.facing='front';
      button.lookX='0px';button.style.setProperty('--look-x','0px');
      if(button.classList.contains('faces-left'))button.classList.remove('faces-left');
    }
  }
  function resetAllActorAnimations(clearAction=false,clearFacing=false){
    if(clearAction){clearTimeout(interactTimer);interactTimer=0;}
    actors.forEach(button=>resetActorAnimation(button,{clearAction,clearFacing}));
  }
  function setActorAction(button,action){
    if(!button)return;
    if(action!=='repair'&&action!=='interact')action='';
    if((button.dataset.action||'')===action)return;
    resetGait(button);
    clearActorAction(button);
    if(!action)return;
    button.dataset.action=action;
    button.classList.add(action==='repair'?'is-repairing':'is-acting');
  }
  function syncSelfAction(){
    const button=actors.get(G.playerId);if(!button)return;
    const repairing=!!G.isRepairing&&G.phase==='gameplay'&&G.isAlive&&open;
    if(repairing){
      if(interactTimer){clearTimeout(interactTimer);interactTimer=0;}
      if(button.dataset.action!=='repair')setActorAction(button,'repair');
    }else if(button.dataset.action==='repair'){
      clearActorAction(button);
      resetGait(button,true);
    }
  }
  function cancelInteract(){
    clearTimeout(interactTimer);interactTimer=0;
    const button=actors.get(G.playerId);
    if(button?.dataset.action==='interact'){clearActorAction(button);resetGait(button,true);}
  }
  function interact(){
    syncSelfAction();
    const button=actors.get(G.playerId);
    if(!button||!open||G.phase!=='gameplay'||!G.isAlive||G.isRepairing)return false;
    if(button.dataset.action==='repair')return false;
    clearTimeout(interactTimer);
    setActorAction(button,'interact');
    interactTimer=setTimeout(()=>{
      interactTimer=0;
      const self=actors.get(G.playerId);
      if(self?.dataset.action==='interact'){clearActorAction(self);resetGait(self,true);}
    },320);
    schedule();
    return true;
  }
  function idleDelayFor(id,seat){
    return window.Suits?.idleDelay?.(id,seat)||'-0.000s';
  }
  function applyFacing(button,facing,sideLeft,lookX){
    if(button.facing!==facing){button.facing=facing;button.dataset.facing=facing;}
    if(facing==='side'){
      button.sideLeft=!!sideLeft;
      if(button.classList.contains('faces-left')!==button.sideLeft)button.classList.toggle('faces-left',button.sideLeft);
    }else if(button.classList.contains('faces-left'))button.classList.remove('faces-left');
    const look=facing==='back'?lookX:'0px';
    if(button.lookX!==look){button.lookX=look;button.style.setProperty('--look-x',look);}
  }
  // Velocity-smoothed facing from real frame deltas, independent of frame rate.
  function updateFacing(button,dx,dy,elapsed){
    const dt=Math.min(.12,Math.max(.004,elapsed/1000));
    const rawX=dx/dt, rawY=dy/dt;
    const alpha=1-Math.exp(-dt/.05);
    let vx=button.driveX||0, vy=button.driveY||0;
    if(vx&&Math.sign(rawX)===-Math.sign(vx)&&Math.abs(rawX)>12)vx=rawX*.55;
    else vx+=(rawX-vx)*alpha;
    if(vy&&Math.sign(rawY)===-Math.sign(vy)&&Math.abs(rawY)>12)vy=rawY*.55;
    else vy+=(rawY-vy)*alpha;
    button.driveX=vx;button.driveY=vy;
    const ax=Math.abs(vx), ay=Math.abs(vy);
    if(ax<8&&ay<8)return;
    let facing=button.facing||'front';
    const previousFacing=facing, previousLeft=!!button.sideLeft;
    const bias=1.35;
    if(facing==='side'){
      if(ay>ax*bias)facing=vy>=0?'front':'back';
    }else if(ax>ay*bias)facing='side';
    else if(ay>8)facing=vy>=0?'front':'back';
    const sideLeft=facing==='side'?(Math.abs(vx)>6?vx<0:!!button.sideLeft):!!button.sideLeft;
    // Keep a new heading on screen for a few frames before flipping again, so
    // stuttered taps and quick reversals never strobe between poses.
    const changed=facing!==previousFacing||(facing==='side'&&sideLeft!==previousLeft);
    const now=button.lastSampleAt||0;
    if(changed&&now-(button.facingAt||0)<FACING_DWELL)return;
    if(changed)button.facingAt=now;
    const share=ax+ay>0?ax/(ax+ay):0;
    const look=facing==='back'&&share>.32?(vx<0?'-2px':'2px'):'0px';
    applyFacing(button,facing,sideLeft,look);
  }
  function actorViewportVisible(point,rect){
    return !rect||(point.x+56>=rect.left&&point.x-56<=rect.right&&point.y+72>=rect.top&&point.y-88<=rect.bottom);
  }

  function fitting(e) {
    const {kind, x, y, w, h} = e;
    const rim = `<rect class="fitting-shadow" x="-3" y="7" width="${w+6}" height="${h}" rx="14"/><rect class="fitting-body" width="${w}" height="${h}" rx="12"/><path class="fitting-lip" d="M14 5H${w-14}"/><g class="fitting-fasteners">${[[7,9],[w-7,9],[7,h-9],[w-7,h-9]].map(([cx,cy])=>`<circle cx="${cx}" cy="${cy}" r="1.6"/>`).join('')}</g>`;
    let art = '';
    if (kind === 'bench') {
      art = `<rect class="fitting-inset" x="12" y="13" width="${w-24}" height="${h-26}" rx="7"/><rect class="fitting-glass" x="23" y="24" width="${w*.38}" height="${h-48}" rx="4"/><path class="fitting-line" d="M${w*.56} 25v${h-48}m13 -${h-48}v${h-48}"/><circle class="fitting-ring" cx="${w-35}" cy="${h/2}" r="16"/><circle class="fitting-detail" cx="${w-35}" cy="${h/2}" r="6"/><g class="fitting-sample"><path d="M40 32v12m8 -12v12m8 -12v12"/><path d="M35 47h26"/></g><path class="fitting-cable" d="M${w*.63} ${h}v10q0 7 -7 7h-27"/>`;
    } else if (kind === 'specimen') {
      art = `<rect class="fitting-inset" x="14" y="12" width="${w-28}" height="${h-24}" rx="22"/><path class="fitting-line" d="M${w/2} 14v${h-28}M25 ${h/2}h${w-50}"/><ellipse class="fitting-glass" cx="${w/2}" cy="${h/2}" rx="61" ry="30"/><path class="fitting-organic" d="M${w/2-22} ${h/2+8}q-12 -28 12 -23q25 -10 32 14q-9 24 -44 9Z"/>`;
    } else if (kind === 'core') {
      art = `<circle class="reactor-plinth" cx="${w/2}" cy="${h/2}" r="93"/><circle class="fitting-ring" cx="${w/2}" cy="${h/2}" r="75"/><circle class="reactor-inner" cx="${w/2}" cy="${h/2}" r="53"/><circle class="fitting-inset" cx="${w/2}" cy="${h/2}" r="28"/>${Array.from({length:8},(_,i)=>`<path class="reactor-fin" transform="rotate(${i*45} ${w/2} ${h/2})" d="M${w/2-9} 14h18l-5 29h-8Z"/>`).join('')}<path class="fitting-line" d="M${w/2-10} ${h/2}h20m-10 -10v20"/>`;
      return `<g transform="translate(${x} ${y})" class="room-fitting fitting-core">${art}<circle class="reactor-seal" cx="${w/2}" cy="${h/2}" r="84" stroke-dasharray="3 14"/><path class="fitting-cable" d="M${w/2-90} ${h/2}H0M${w/2+90} ${h/2}H${w}"/></g>`;
    } else if (kind === 'bed') {
      art = `<rect class="bed-cushion" x="14" y="12" width="${w-42}" height="${h-24}" rx="17"/><rect class="bed-pillow" x="24" y="22" width="40" height="${h-44}" rx="9"/><path class="fitting-line" d="M80 17v${h-34}M${w-38} 20v${h-40}"/><path class="medical-cross" d="M${w*.64-13} ${h/2}h26m-13 -13v26"/><rect class="monitor-screen" x="${w-23}" y="24" width="14" height="${h-48}" rx="3"/><path class="fitting-sample" d="M${w-21} ${h/2}h3l2 -6l2 12l2 -6h3"/><path class="bed-rail" d="M85 7h${w-140}M85 ${h-7}h${w-140}"/>`;
    } else if (kind === 'security') {
      art = `<rect class="fitting-inset" x="12" y="12" width="${w-24}" height="${h-24}" rx="6"/>${[0,1,2,3].map(i=>`<rect class="monitor-screen" x="${23+i*(w-40)/4}" y="21" width="${(w-70)/4}" height="${h-46}" rx="4"/><path class="monitor-reflection" d="M${29+i*(w-40)/4} ${h-32}l22 -22"/><path class="monitor-stand" d="M${54+i*(w-40)/4} ${h-22}h22"/>`).join('')}<path class="fitting-cable" d="M${w/2} ${h}v12h-60"/>`;
    } else if (kind === 'cargo') {
      art = `<path class="cargo-strap" d="M28 2h10v${h-4}H28ZM${w-38} 2h10v${h-4}h-10Z"/><rect class="cargo-lid" x="10" y="10" width="${w-20}" height="${h-20}" rx="4"/><path class="fitting-line" d="M22 12v${h-24}M${w-22} 12v${h-24}M12 ${h/2}h${w-24}"/><rect class="cargo-latch" x="${w/2-18}" y="${h/2-10}" width="36" height="20" rx="3"/><path class="cargo-stencil" d="M45 25h22m-22 5h15M${w-65} ${h-25}h20m-20 -5h20"/>`;
    } else if (kind === 'antenna') {
      art = `<rect class="fitting-inset" x="15" y="12" width="${w-30}" height="${h-24}" rx="25"/><ellipse class="dish-bowl" cx="${w/2}" cy="${h/2}" rx="74" ry="62"/><ellipse class="dish-mesh" cx="${w/2}" cy="${h/2}" rx="56" ry="47"/><path class="fitting-line" d="M${w/2-55} ${h/2+38}l55 -38l55 -38M${w/2} ${h/2}v-57"/><circle class="dish-receiver" cx="${w/2}" cy="${h/2}" r="15"/><path class="fitting-cable" d="M${w/2} ${h-12}v20h45"/>`;
    } else if (kind === 'rack' || kind === 'cabinet' || kind === 'battery') {
      const rows = kind === 'rack' ? 4 : 2;
      art = Array.from({length:rows},(_,i)=>{
        const ry=12+i*(h-20)/rows, rh=(h-24)/rows-5;
        return `<rect class="fitting-inset" x="12" y="${ry}" width="${w-24}" height="${rh}" rx="4"/><path class="fitting-line" d="M23 ${ry+rh/2}h${w-68}"/><rect class="fitting-detail" x="${w-33}" y="${ry+rh/2-3}" width="8" height="6" rx="2"/>`;
      }).join('');
    } else if (kind === 'medical') {
      art = `<rect class="fitting-inset" x="12" y="12" width="${w-24}" height="${h-24}" rx="6"/><path class="medical-cross" d="M${w/2-15} ${h/2}h30m-15 -15v30"/>`;
    } else {
      art = `<rect class="monitor-screen" x="12" y="12" width="${w*.52}" height="${h-24}" rx="5"/><path class="fitting-line" d="M${w*.65} 24h${w*.23}m-${w*.23} 12h${w*.23}m-${w*.23} 12h${w*.14}"/>`;
    }
    return `<g transform="translate(${x} ${y})" class="room-fitting fitting-${kind}">${rim}${art}</g>`;
  }

  function deck(geometry=scene,instance='full') {
    const ring = geometry.mapId === 'outpost_ring';
    const outline = ring
      ? 'M128 35H1264Q1369 35 1369 139V557Q1369 661 1264 661H128Q23 661 23 557V139Q23 35 128 35Z'
      : 'M99 35H1293L1369 110V586L1293 661H99L23 586V110Z';
    const walkZone = ring
      ? 'M110 58H1282A62 62 0 0 1 1344 120V576A62 62 0 0 1 1282 638H110A62 62 0 0 1 48 576V120A62 62 0 0 1 110 58Z'
      : 'M82 58H1310L1344 92V604L1310 638H82L48 604V92Z';
    const ribs = ring
      ? '<path d="M154 48Q70 128 70 348T154 648M1238 48q84 80 84 300t-84 300"/>'
      : '<path d="M46 133l76 -75h1148l76 75M46 563l76 75h1148l76 -75"/>';
    const material='room-'+geometry.mapId+'-'+geometry.room.toLowerCase()+'-'+instance;
    const seams = ring
      ? 'M116 148Q142 123 193 123H1199Q1250 123 1276 148M116 548Q142 573 193 573H1199Q1250 573 1276 548M306 123Q267 206 261 260m0 176q6 54 45 137M1086 123q39 83 45 137m0 176q-6 54-45 137'
      : 'M121 137l25-26h1100l25 26M121 559l25 26h1100l25-26M480 111v110l-23 24v33m0 140v33l23 24v110M912 111v110l23 24v33m0 140v33l-23 24v110';
    const floor = instance === 'full' ? `<path class="deck-walk-zone" d="${walkZone}"/><path class="deck-seams" d="${seams}"/><path class="deck-edge-lights" d="M204 81h32m920 0h32M204 615h32m920 0h32"/>` : '';
    const projection = 'xMidYMid meet';
    return `<svg class="interior-deck" viewBox="${roomViewBox}" preserveAspectRatio="${projection}" aria-hidden="true" style="--deck-fill:url(#${material}-deck);--walk-fill:url(#${material}-floor);--fitting-fill:url(#${material}-fitting)">
      <defs><linearGradient id="${material}-deck" x2="0" y2="1"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface-sunken)"/></linearGradient>
      <linearGradient id="${material}-fitting" x2="0" y2="1"><stop stop-color="var(--surface2)"/><stop offset="1" stop-color="var(--surface-raised)"/></linearGradient>
      ${floor ? `<radialGradient id="${material}-floor" r=".72"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface)"/></radialGradient>` : ''}</defs>
      <path class="deck-hull" d="${outline}"/><path class="deck-ribs" d="${outline}"/>${floor}
      ${floor ? `<g class="deck-stencil" fill="none" stroke="var(--sector)" opacity=".32">
        <path stroke-width="3" d="M151 180v-33h93m904 0h93v33M151 516v33h93m904 0h93v-33"/>
        <path stroke-width="9" stroke-dasharray="12 7" d="M400 86H992M400 610H992"/>
        <circle cx="696" cy="348" r="109" stroke-dasharray="32 5" stroke-width="3"/>
        <path d="M557 348h278M696 209v278M75 316h105m1032 0h105M75 380h105m1032 0h105"/>
      </g>` : ''}
      <g class="deck-construction">${ribs}<path d="M348 49v23m348 -23v23m348 -23v23M348 624v23m348 -23v23m348 -23v23"/></g>
      <g class="deck-services"><path d="M180 77h174m684 0h174M180 619h174m684 0h174"/><path class="deck-drains" d="M181 615v9m10 -9v9m10 -9v9m10 -9v9m969 -9v9m10 -9v9m10-9v9m10-9v9"/></g>${floor && window.DeckArt ? DeckArt.draw(geometry,material,walkZone) : geometry.equipment.map(fitting).join('')}</svg>`;
  }

  function objectArt(record) {
    const wrap=(content,box='0 0 80 64')=>`<svg shape-rendering="crispEdges" preserveAspectRatio="xMidYMid meet" viewBox="${box}" aria-hidden="true">${content}</svg>`;
    if(record.action==='exit')return Habitat.gate(record.edge,record.caption);
    if(record.body)return window.Incident?.fallen(record.body)||wrap('<path fill="#9de6eb" d="M6 30H40V19H70V43H6Z"/><path fill="#182235" d="M44 25h21v8H44Z"/>');
    const swatch={vent:'#ffae64',meeting:'#ff6856',camera:'#78caff',inspect:'#bf9bff',fix:'#ffca63'}[record.action]||'#75f2da';
    const face={
      vent:'M7 6h2v5H7zM10 6h2v5h-2zM13 6h2v5h-2z',
      meeting:'M9 5h4v1h1v4h-1v1H9v-1H8V6h1z',
      camera:'M6 6h6v4H6zM13 7h1V6h2v4h-2V9h-1z',
      inspect:'M8 5h4v1h1v4h-1v1H8v-1H7V6h1zM13 10h2v2h-2z',
      fix:'M7 5h2v2h2V5h2v4h-1v1h-2v2H8v-2h1V9H7z'
    }[record.action]||'M7 6h8v2H7zM7 9h5v1H7z';
    const detail=record.action==='meeting'?'M10 6h2v2h-2zM10 9h2v1h-2z':
      record.action==='inspect'?'M9 7h2v2H9z':'';
    return wrap(`<path fill="#060d1b" d="M4 3h14v2h2v8h-2v2H4v-2H2V5h2Z"/>
      <path fill="#60768e" d="M5 4h12v1h2v7H3V5h2Z"/>
      <path fill="#132037" d="M5 5h12v6H5Z"/>
      <path fill="${swatch}" fill-rule="evenodd" d="${face}${detail}M6 13h10v1H6Z"/>
      <path fill="#dcf9ff" d="M5 4h6v1H5zM3 7h1v2H3zM18 7h1v2h-1z"/>`,'0 0 22 17');
  }

  function placeRoomHeader() {
    const desktop = desktopLayout.matches;
    const focusedBack = document.activeElement === back;
    const titleHost = desktop ? hudLeft : stage;
    if (stageHeader.parentElement !== titleHost) titleHost.prepend(stageHeader);
    const roomHeaderHost = desktop ? stageHeader : view;
    if (roomHeader.parentElement !== roomHeaderHost) roomHeaderHost.prepend(roomHeader);
    const mapName = stationTitle.textContent;
    backLabel.textContent = desktop ? mapName : 'Station map';
    back.setAttribute('aria-label', desktop ? `Back to ${mapName} map` : 'Back to Station map');
    const hintHost = desktop ? floor : roomHeader;
    if (hintHost && walkHint.parentElement !== hintHost) hintHost.append(walkHint);
    if (focusedBack && document.activeElement !== back) back.focus({preventScroll:true});
  }

  function position() {
    if (!open) return;
    if(!world)return;
    Pilot.resize(world);
    draw();
  }
  function cullOffscreen(rect=window.Pilot?.viewportRect?.(48)) {
    if(!rect)return;
    for(const item of cullItems){
      const visible=item.x+item.w>=rect.left&&item.x<=rect.right&&item.y+item.h>=rect.top&&item.y<=rect.bottom;
      if(item.el.classList.contains('is-offscreen')===visible)item.el.classList.toggle('is-offscreen',!visible);
    }
  }

  function placeOnFloor(node, point) {
    if(node.deckX!==point.x){node.deckX=point.x;node.style.left=point.x/WORLD.width*100+'%'}
    if(node.deckY!==point.y){node.deckY=point.y;node.style.top=point.y/WORLD.height*100+'%'}
  }

  function clearPending() {clearTimeout(pendingTimer);clearTimeout(dispatchTimer);dispatchTimer=0;latestRequest='';}
  function close(focus=true) {
    cancelQueuedAction();
    resetAllActorAnimations(true,true);
    window.Pilot?.stop();
    open=false;view.hidden=true;roomHeader.hidden=true;setVeilVisible(false);map.style.visibility='';cancelAnimationFrame(frame);frame=0;
    if(screen.classList.contains('room-exploring'))screen.classList.remove('room-exploring');
    view.getAnimations({subtree:true}).forEach(a=>a.cancel());
    if(focus)map.querySelector('.current')?.focus({preventScroll:true});
  }

  function normalize(data,geometry=scene,expectedRoom=room) {
    if(!data || data.room!==expectedRoom || !P.pointValid(geometry,data.to) || !Array.isArray(data.path) || !data.path.length || data.path.length>250 || !Number.isFinite(data.duration) || data.duration<0 || !Number.isFinite(data.startedAt) || data.path.some(p=>!P.pointValid(geometry,p)))return null;
    const now=clockNow();
    const age=Math.max(0,(data.sentAt??data.startedAt)-data.startedAt)+Math.max(0,now-(data.receivedAt??now));
    return {...data,serverStartedAt:data.startedAt,startedAt:now-age};
  }
  // Visual offsets never enter the authoritative interaction check.
  function visual(m, now = clockNow()) {
    if(m?.bridge && now<m.bridge.startedAt+m.bridge.duration){
      return P.sample(m.bridge,now);
    }
    const point=P.sample(m,now);
    if(!m?.offset || now>=m.offset.until || !scene)return point;
    const k=Math.min(1,(m.offset.until-now)/m.offset.span);
    const blend=k*k*(3-2*k);
    const shown={x:point.x+m.offset.x*blend,y:point.y+m.offset.y*blend};
    return P.segmentClear(scene,point,shown) ? shown : point;
  }
  function reconcile(id, motion) {
    const now=clockNow(), previous=motions.get(id);
    if(previous && motion.steering && !document.hidden){
      const from=visual(previous,now);
      // A steering acknowledgement is timed at the server. Keep the local
      // clock on a matching sweep instead of losing one network trip per packet.
      if(id===G.playerId && previous.steering && motion.duration>0 && previous.duration>0){
        const a=previous.path[0], b=motion.path[0];
        const sameHeading=(previous.to.x-a.x)*(motion.to.x-b.x)+(previous.to.y-a.y)*(motion.to.y-b.y)>0;
        const age=now-previous.startedAt;
        if(sameHeading && age>=0 && age<120 && P.distance(a,b)<12){
          motion={...motion,startedAt:Math.min(motion.startedAt,previous.startedAt)};
        }
      }
      const to=P.sample(motion,now),error=P.distance(from,to);
      if(error>.04 && error<48 && P.segmentClear(scene,from,to)){
        const span=id===G.playerId?Math.min(135,64+error*2):110;
        motion={...motion,offset:{x:from.x-to.x,y:from.y-to.y,span,until:now+span}};
      } else if(id!==G.playerId && error>.04 && error<96 && P.pointValid(scene,from) && P.pointValid(scene,to)){
        try{
          const path=P.route(scene,from,to);
          motion={...motion,bridge:{path,startedAt:now,duration:Math.min(140,55+error*1.4),leadIn:0,brake:0}};
        }catch{}
      }
    }
    motions.set(id,motion);
  }
  function at(id) {return visual(motions.get(id));}
  // Positions used for reach checks never include the visual reconciliation
  // offset. Within a frame, sample each suit once at the same instant.
  let framePositions=null;
  function positionOf(id) {
    if(framePositions?.has(id))return framePositions.get(id);
    const crew=G.roomPlayers[G.currentRoom]||[];
    const member=crew.find(p=>p.id===id);
    if(!member||member.isAlive===false||member.inTransit)return null;
    if(room===G.currentRoom&&motions.has(id))return P.sample(motions.get(id),clockNow());
    const geometry=P.layout(G.currentRoom,G.map?.id);
    const snapshot=normalize(member.interior,geometry,G.currentRoom);
    return snapshot?P.sample(snapshot,clockNow()):P.spawnPositions(geometry,crew.filter(p=>p.isAlive!==false).map(p=>p.id))[id];
  }
  function canAt(action,point) {
    const geometry=P.layout(G.currentRoom,G.map?.id),accepted=room===G.currentRoom?authoritative.get(G.playerId):null;
    return G.isAlive&&G.phase==='gameplay'&&!G.isMoving&&!G.activeTaskId&&!G.pendingTaskId&&!G.isRepairing&&P.inReach(geometry,positionOf(G.playerId),point,action)&&(!accepted||P.inReach(geometry,P.sample(accepted),point,action));
  }
  function nearby(action) {
    const self=positionOf(G.playerId);
    if(!self)return [];
    return (G.roomPlayers[G.currentRoom]||[]).filter(p=>p.id!==G.playerId&&p.isAlive!==false&&!p.inTransit&&(action!=='kill'||!G.teammates.includes(p.id))&&canAt(action,positionOf(p.id))).sort((a,b)=>P.distance(self,positionOf(a.id))-P.distance(self,positionOf(b.id)));
  }
  function bodyPoint(body) {return body.position||P.project(P.layout(G.currentRoom,G.map?.id),{x:WORLD.width/2,y:WORLD.height/2});}
  function nearbyBodies(action) {return G.visibleBodies.filter(b=>b.room===G.currentRoom&&!b.reported&&canAt(action,bodyPoint(b))).sort((a,b)=>P.distance(positionOf(G.playerId),bodyPoint(a))-P.distance(positionOf(G.playerId),bodyPoint(b)));}
  function standingPoint(geometry,point,action) {
    const gap = 56;
    const dy = point.y + gap <= geometry.bounds.bottom ? gap : -gap;
    for (const [dx, offsetY] of [[0,dy],[-gap,0],[gap,0]]) {
      const floor = P.project(geometry,{x:point.x+dx,y:point.y+offsetY});
      if (P.distance(floor,point) > P.RADIUS && P.inReach(geometry,floor,point,action)) return floor;
    }
    return point;
  }
  // A mouse can operate equipment in reach, but must never plot a walk.
  // Native keyboard activation has detail zero. A touch activation identifies its pointer.
  let mouseClick;
  window.addEventListener('click',event=>{
    mouseClick=event.detail>0 && (event.pointerType==='mouse'||
      (!event.pointerType&&!event.sourceCapabilities?.firesTouchEvents))?event:null;
  },true);
  const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  function bearingInfo(from, to) {
    if (!from || !to) return null;
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.ceil(Math.hypot(dx, dy));
    if (dist < 1) return { dir: '', dist: 0, text: '0 units' };
    const dir = COMPASS[(Math.round((Math.atan2(dy, dx) * 4) / Math.PI) + 8) % 8];
    return { dir, dist, text: dir + ' · ' + dist + ' units' };
  }
  function walkCue() {
    const touchOnly = window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(hover: hover)').matches;
    if (touchOnly) return 'the touch stick';
    const wk = k => window.flightKey?.(k) || k;
    return document.documentElement.dataset.letters === 'off'
      ? 'the arrow keys'
      : wk('W') + wk('A') + wk('S') + wk('D') + ' or the arrow keys';
  }
  function manualOnly(targetPoint){
    if(!mouseClick?.eventPhase)return false;
    const info=targetPoint?bearingInfo(positionOf(G.playerId),targetPoint):null;
    const prefix=info&&info.dist>0?info.text+' — ':'';
    toast(prefix+'move closer with '+walkCue()+'.','info');
    return true;
  }
  function goToAction(action,target,run) {
    if(!G.isAlive||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing)return;
    cancelQueuedAction();
    if(!socket.connected){toast('Reconnect before moving.','warning');return;}
    const geometry=P.layout(G.currentRoom,G.map.id);
    const point=action==='task'?P.taskPoint(geometry,target):P.actionPoint(geometry,action,target);
    if(canAt(action,point)){run();return;}
    if(manualOnly(point))return;
    if(!open)enter();
    queuedAction={room:G.currentRoom,point,action,run};
    walkHint.textContent='Walking to '+(action==='task'?'task station':action==='exit'?nameOf(target):action==='vent'?'vent':action+' console');
    walk(action==='exit'?P.exitLanding(geometry,target):standingPoint(geometry,point,action),null,true);
  }
  function selectPlayer(id) {
    cancelQueuedAction();
    selectedPlayer=id;selectedBody=null;
    const kind=G.role==='parasite'?'kill':G.variant==='medic'?'protect':null;
    const targetPos=positionOf(id);
    if(kind&&!canAt(kind,targetPos)&&!manualOnly(targetPos))walk(null,id);
    renderContext();
  }
  function renderContext(attackTargets) {
    if(!open||!context)return;
    let point=null,label='',action='',run;
    const person=(G.roomPlayers[G.currentRoom]||[]).find(p=>p.id===selectedPlayer&&p.isAlive!==false&&!p.inTransit);
    if(person){
      point=positionOf(person.id);
      if(G.role==='parasite'&&!G.teammates.includes(person.id)&&canAt('kill',point)&&!G.killCooldown){label='Kill';action='kill';run=()=>doKill(person.id);}
      else if(G.variant==='medic'&&!G.medicUsed&&canAt('protect',point)){label='Protect';action='protect';run=()=>doProtect(person.id);}
    }
    const body=G.visibleBodies.find(b=>b.bodyId===selectedBody&&!b.reported&&b.room===G.currentRoom);
    if(!body)selectedBody=null;
    if(body&&G.isAlive){
      point=bodyPoint(body);
      const name=body.playerName||body.bodyName||'body';
      if(canAt('report',point)){label='Report '+name;action='report';run=()=>reportBody(body.bodyId);}
      else {
        const info=bearingInfo(positionOf(G.playerId),point);
        label=(info?.text||'Out of reach')+' · move closer';
        action='bearing';
        run=()=>{if(!manualOnly(point))toast((info?.text||'Out of reach')+' — move closer with '+walkCue()+'.','info');};
      }
    }
    const targets=attackTargets??(G.role==='parasite'?nearby('kill'):[]);
    actors.forEach((button,id)=>{
      button.classList.toggle('is-selected',id===selectedPlayer);
      button.classList.toggle('in-attack-range',targets.some(p=>p.id===id));
    });
    objects.forEach(o=>o.button.classList.toggle('is-selected',!!o.body&&o.body.bodyId===selectedBody));
    if(context.hidden!==!run)context.hidden=!run;
    if(!run){placeLabels();return;}
    let button=context.querySelector('button');
    if(!button){button=document.createElement('button');button.type='button';button.className='btn';context.append(button);}
    if(button.dataset.action!==action)button.dataset.action=action;if(button.textContent!==label)button.textContent=label;button.setAttribute('aria-label',label+' '+(person?.name||body?.playerName||'body'));button.onclick=run;
    let clean=context.querySelector('[data-action="clean"]');
    if(body&&G.variant==='janitor'&&!G.janitorUsed&&canAt('clean',point)){
      if(!clean){clean=document.createElement('button');clean.type='button';clean.className='btn';clean.dataset.action='clean';context.append(clean);}
      clean.textContent='Clean';clean.onclick=()=>cleanBody(body.bodyId);
    }else clean?.remove();
    context.classList.toggle('is-danger',action==='kill');
    const target = person
      ? actors.get(person.id)?.querySelector('.interior-suit')
      : objects.get('body:'+body.bodyId)?.button.querySelector('svg');
    placeLabels(target);
  }
  function syncObjects() {
    if(!open||!scene)return;
    const records=[];
    for (const dest of G.map.adjacency?.[room] || []) {
      const point = P.actionPoint(scene, 'exit', dest);
      records.push({id: 'exit:' + dest, targetRoom: dest, point, ...Habitat.mount(scene,point),
        label: 'Exit to ' + nameOf(dest), caption: nameOf(dest), run: () => moveToRoom(dest), action: 'exit'});
    }
    G.tasks.filter(t=>t.room===room&&!t.isFake&&!G.completedTasks.includes(t.id)&&G.role==='human').forEach(t=>records.push({id:'task:'+t.id,point:P.taskPoint(scene,t),label:t.name,caption:'Work',icon:'tasks',run:()=>openTask(t),action:'task'}));
    records.push({id:'meeting',point:P.actionPoint(scene,'meeting'),label:'Meeting',icon:'bell',run:()=>{if(canAt('meeting',P.actionPoint(scene,'meeting')))callMeeting();else goToAction('meeting',null,()=>toast('At the emergency panel. Press Meeting to call.','info'));},action:'meeting'});
    if(G.isAlive&&G.role==='parasite'&&(G.map.vents||[]).some(v=>v.a===room||v.b===room))records.push({id:'vent',point:P.actionPoint(scene,'vent'),label:'Vent',icon:'vent',run:()=>document.getElementById('btn-vent')?.click(),action:'vent'});
    if(G.role==='human'&&room==='Security')records.push({id:'camera',point:P.actionPoint(scene,'camera'),label:'Cameras',icon:'camera',run:useCamera,action:'camera'});
    if(G.variant==='detective'&&!G.detectiveUsed)records.push({id:'inspect',point:P.actionPoint(scene,'inspect'),label:'Inspect',icon:'inspect',run:inspectRoom,action:'inspect'});
    if(G.activeSabotage&&G.role==='human'&&{lights:'Lab',reactor:'Reactor',doors:'Security',comms:'Communications'}[G.activeSabotage.type]===room)records.push({id:'fix',point:P.actionPoint(scene,'fix'),label:'Repair',icon:'fix',run:fixSabotage,action:'fix'});
    G.visibleBodies.filter(b=>b.room===room&&!b.reported).forEach(b=>{
      const point = bodyPoint(b);
      records.push({id:'body:'+b.bodyId,body:b,point,label:'Body: '+(b.playerName||b.victimName||b.bodyName||'Unknown crew'),caption:'Body',action:'report',run:()=>{
        cancelQueuedAction();
        const stack=G.visibleBodies.filter(o=>!o.reported&&o.room===room&&P.distance(bodyPoint(o),point)<52);
        const previous=stack.findIndex(o=>o.bodyId===selectedBody);
        const target=stack[(previous+1)%stack.length]||b;
        selectedBody=target.bodyId;selectedPlayer=null;
        const bodyPos=bodyPoint(target);
        if(!canAt('report',bodyPos)&&!manualOnly(bodyPos)){
          const info=bearingInfo(positionOf(G.playerId),bodyPos);
          toast((info?.text||'Out of reach')+' — move closer with '+walkCue()+'.','info');
        }
        renderContext();
      }});
    });
    const ids=new Set(records.map(r=>r.id));
    objects.forEach((value,key)=>{if(!ids.has(key)){value.button.remove();objects.delete(key);}});
    let doorStateChanged=false;
    records.forEach((record,index)=>{
      let stored=objects.get(record.id);
      if(!stored){const button=document.createElement('button');button.type='button';button.className='interior-object';stored={button};objects.set(record.id,stored);world.append(button);}
      Object.assign(stored,record);
      const button=stored.button;button.dataset.object=record.id;button.dataset.action=record.action;button.setAttribute('aria-label',record.label);button.title=record.label;
      const bridgeDown=window.StationRules?.isSystemAffected?.(G.activeSabotage?.type,G.stationEvent?.phase==='active'?G.stationEvent.id:null,'outpost_bridge')??(G.activeSabotage?.type==='lights');
      const locked=record.action==='exit'&&!!(G.doors[room]||G.doors[record.targetRoom]||P.passage(scene.mapId,room,record.targetRoom,G.activeSabotage?.type,bridgeDown).blocked);
      const nextDisabled=!!G.isRepairing||!!G.activeTaskId||!!G.pendingTaskId||G.isMoving||locked;
      if(record.action==='exit'&&(button.classList.contains('is-locked')!==locked||button.disabled!==nextDisabled)){
        doorStateChanged=true;
      }
      button.disabled=nextDisabled;
      button.classList.toggle('is-locked',locked);button.dataset.room=record.targetRoom||'';
      button.dataset.edge=record.edge||'';
      button.classList.toggle('caption-on-left',!!record.captionOnLeft);
      if(locked)button.title='Door locked: '+nameOf(record.targetRoom);
      const art=objectArt(record);
      if(stored.art!==art){button.innerHTML=art;const label=document.createElement('span');label.className='object-caption';button.append(label);stored.art=art;if(record.body)window.Incident?.fall(button,record.body);}
      button.querySelector('.object-caption').textContent=record.caption||record.label;
      if(record.action==='task' || record.action==='vent') button.classList.add('has-floor-label');
      if(record.body){const id=record.body.playerId||G.players.find(p=>p.name===(record.body.playerName||record.body.victimName||record.body.bodyName))?.id;button.style.setProperty('--crew-color',id?playerColorById(id):'var(--text3)');}
      placeOnFloor(button,record.anchor||record.point);
      const nearbyObjects=record.anchor?0:records.slice(0,index).filter(r=>!r.body&&!record.body&&P.distance(r.point,record.point)<35).length;
      const inward=record.point.x>WORLD.width/2?-1:1;
      button.style.setProperty('--object-offset',nearbyObjects*48*inward+'px');
      button.onclick=record.run;
      if(record.action==='exit'){
        button.style.setProperty('--gate-status',locked?'#ff7366':'var(--sector)');
        if(!cullItems.some(c=>c.el===button)){
          cullItems.push({el:button,x:record.point.x-66,y:record.point.y-66,w:132,h:132});
        }
      }
    });
    if(doorStateChanged||(veil&&!veil.hasAttribute('hidden')!==(G.activeSabotage?.type==='lights'&&G.isAlive&&G.phase==='gameplay')))schedule();
    Pilot.mark(objects,room);
  }
  function schedule() {if(open&&!frame)frame=requestAnimationFrame(draw);}
  function placeLabels(target) {
    if(!target || !context)return;
    const host=target.closest('button');
    context.style.left=host.style.left;
    context.style.top=host.style.top;
    context.style.translate=host.style.translate;
  }

  // Measure only consecutive frames of real movement, not time spent idle.
  // Once overloaded, defer decorative animation during travel for this room.
  let previousFrame=0,slowFrames=0;
  function trackCost(now,moving){
    if(!moving||document.hidden){previousFrame=0;return;}
    const dt=now-previousFrame;
    previousFrame=now;
    if(dt>0&&dt<200&&slowFrames<12){
      slowFrames=Math.max(0,slowFrames+(dt>27?2:-1));
      if(slowFrames>=12)world.classList.add('limited-motion-budget');
    }
  }

  function draw() {
    cancelAnimationFrame(frame);frame=0;
    if(!open||!world)return;
    const now=performance.timeOrigin+performance.now();let moving=false;
    const names=[];
    const still=reduced();
    const animateGait=!still&&document.documentElement.dataset.moving!=='off';
    const viewport=window.Pilot?.viewportRect?.(48)||null;
    const positionsForActions=new Map();
    syncSelfAction();
    for(const member of G.roomPlayers[room]||[]){
      if(member.isAlive!==false&&!member.inTransit&&motions.has(member.id)){
        positionsForActions.set(member.id,P.sample(motions.get(member.id),now));
      }
    }
    actors.forEach((button,id)=>{
      const m=motions.get(id);if(!m)return;
      const walking=now<m.startedAt+m.duration;
      const point=visual(m,now);
      const offscreen=!actorViewportVisible(point,viewport);
      if(button.isOffscreen!==offscreen){
        button.isOffscreen=offscreen;
        button.classList.toggle('is-offscreen',offscreen);
      }
      const prev=button.lastPoint;
      let dx=0,dy=0,distance=0,elapsed=0;
      if(prev){
        // The loop sleeps while everyone stands still. When a motion began after
        // the last drawn frame, measure the first stride from the motion origin
        // instead of counting the idle gap as travel.
        const fresh=walking&&m.startedAt>button.lastSampleAt;
        const base=fresh?visual(m,m.startedAt):prev;
        dx=point.x-base.x;dy=point.y-base.y;distance=Math.hypot(dx,dy);
        elapsed=now-(fresh?m.startedAt:button.lastSampleAt||now);
        prev.x=point.x;prev.y=point.y;
      }else button.lastPoint={x:point.x,y:point.y};
      button.lastSampleAt=now;
      if(walking&&button.dataset.action==='interact')cancelInteract();
      const action=button.dataset.action||'';
      const acting=action==='repair'||action==='interact';
      let gaitMoving=false;
      if(acting){
        if(button.wasWalking||button.stride||button.stepIndex||button.classList.contains('is-walking')||button.dataset.step!=='0'||button.stepDirty)resetGait(button,true);
      }else if(walking&&elapsed>=0&&elapsed<=250&&distance>=Math.max(GAIT_JUMP,elapsed*GAIT_JUMP_SPEED)){
        // Teleport or resync: impossible speed for a walking suit settles without a step burst.
        // The threshold scales with frame time so slow devices keep their stride.
        resetGait(button,true);
      }else if(walking&&elapsed>0&&elapsed<=250&&distance>=GAIT_EPS){
        button.movingUntil=now+GAIT_GRACE;
        updateFacing(button,dx,dy,elapsed);
        if(animateGait){
          button.stride=((button.stride||0)+distance)%GAIT_CYCLE;
          // A tiny tolerance keeps 24px boundaries steady despite clock quantization at epoch-sized timestamps.
          const step=Math.floor((button.stride+1e-3)/GAIT_STEP)%4;
          if(button.stepIndex!==step){
            button.stepIndex=step;
            if(button.isOffscreen)button.stepDirty=true;else button.dataset.step=String(step);
          }
        }else{
          button.stride=0;
          if(button.stepIndex!==1){
            button.stepIndex=1;
            if(button.isOffscreen)button.stepDirty=true;else button.dataset.step='1';
          }
        }
        button.wasWalking=true;
        gaitMoving=true;
      }else if(walking&&elapsed>0&&elapsed<=250&&button.wasWalking&&now<(button.movingUntil||0)){
        gaitMoving=true;
      }
      if(!walking||(!gaitMoving&&now>=(button.movingUntil||0))){
        if(button.wasWalking||button.stride||button.stepIndex||button.classList.contains('is-walking')||button.dataset.step!=='0'||button.stepDirty)resetGait(button,true);
      }
      const walkingCue=gaitMoving&&!acting;
      if(walking||now<(m.offset?.until||0)||(m.bridge&&now<m.bridge.startedAt+m.bridge.duration))moving=true;
      if(id===G.playerId){
        world.classList.toggle('steering',walking);
        const mark=walking&&!m.steering;
        if(goalMark.hidden===mark)goalMark.hidden=!mark;
        if(mark)placeOnFloor(goalMark,m.to);
      }
      if(button.stepDirty&&!offscreen){button.stepDirty=false;button.dataset.step=String(button.stepIndex||0);}
      // A suit moves in world pixels. Updating its translation avoids a
      // layout of both the suit and its two name labels on every frame.
      // Offscreen suits still keep their position (the camera can pan back at any time)
      // but skip labels, depth hints and stride writes while paused by CSS.
      const tx=point.x,ty=point.y;
      if(button.deckX!==tx||button.deckY!==ty){
        button.deckX=tx;button.deckY=ty;
        button.style.translate=tx+'px '+ty+'px';
      }
      if(button.classList.contains('is-walking')!==walkingCue)button.classList.toggle('is-walking',walkingCue);
      names.push({button,point,priority:id===G.playerId?2:id===selectedPlayer?1:0,offscreen});
      if(offscreen)return;
      const depth=String(10+Math.floor(point.y));
      if(button.style.zIndex!==depth)button.style.zIndex=depth;
      button.classList.toggle('near-top',point.y<62);
      button.classList.toggle('near-left',point.x<100);
      button.classList.toggle('near-right',WORLD.width-point.x<100);
    });
    const self=names.find(entry=>entry.priority===2)?.point;
    const labels=[];
    for(const {button,point,priority,offscreen} of names.sort((a,b)=>b.priority-a.priority)){
      if(offscreen)continue;
      const crowded=!priority&&labels.some(p=>Math.abs(p.x-point.x)<63&&Math.abs(p.y-point.y)<15);
      button.classList.toggle('crowded',crowded);
      if(!crowded)labels.push(point);
    }
    framePositions=positionsForActions;
    try {
      const positions=names.map(n=>n.point);
      for(const o of objects.values()){
        const near=canAt(o.action,o.point);
        if(o.action==='exit'){
          const radius=o.button.classList.contains('passing')?96:82;
          const occupied=!o.button.disabled && positions.some(point=>P.distance(point,o.point)<radius);
          if(occupied!==o.button.classList.contains('passing')){
            o.button.classList.toggle('passing',occupied);
            if(near)sfx('hatch');
          }
        }
        o.button.classList.toggle('is-near',near);
      }
      for(const {head,x,y,w,rise} of housings){
        const behind=self&&self.y<y&&self.y>y-rise-32&&self.x>x-16&&self.x<x+w+16;
        head.classList.toggle('cutaway',!!behind);
      }
      if(self && Pilot.frame(world,self,objects,actors.get(G.playerId),now))moving=true;
      if(veil){
        const dark=Boolean(G.activeSabotage?.type==='lights'&&G.isAlive&&G.phase==='gameplay'&&self);
        setVeilVisible(dark);
        if(dark){
          const vx=Math.round(self.x-1400),vy=Math.round(self.y-700);
          const next=vx+'px '+vy+'px';
          if(veil.style.translate!==next)veil.style.translate=next;
        }
      }
      cullOffscreen(viewport);
      const targets=G.role==='parasite'?nearby('kill'):[];
      renderContext(targets);
      const signature=[targets[0]?.id,G.variant==='medic'?nearby('protect')[0]?.id:null,nearbyBodies('report')[0]?.bodyId,nearbyBodies('clean')[0]?.bodyId,canAt('fix',P.actionPoint(scene,'fix')),canAt('camera',P.actionPoint(scene,'camera')),G.isRepairing].join(':');
      if(signature!==actionSignature){actionSignature=signature;renderActionBar();}
    } finally {
      framePositions=null;
    }
    if(queuedAction&&queuedAction.room===room&&!latestRequest&&canAt(queuedAction.action,queuedAction.point)){
      const queued=queuedAction;cancelQueuedAction();queued.run();
    }
    trackCost(now,moving);
    if(moving)schedule();
  }

  function walk(point,targetPlayerId,keepAction=false,direction=null) {
    if(!direction&&manualOnly())return;
    if(!keepAction)cancelQueuedAction();
    if(!open||!G.isAlive||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing||!socket.connected){cancelQueuedAction();return;}
    clearTimeout(dispatchTimer);dispatchTimer=0;
    const now=clockNow();
    const isStop=Boolean(direction&&direction.x===0&&direction.y===0);
    const delay=isStop?0:Math.max(0,96-(now-lastDispatch));
    if(delay){
      // A quick release or reversal supersedes the pending steer immediately.
      if(direction){
        const prediction={room,...P.steer(scene,at(G.playerId),direction,now)};
        motions.set(G.playerId,prediction);
        schedule();
      }
      dispatchTimer=setTimeout(()=>walk(point,targetPlayerId,keepAction,direction),delay);
      return;
    }
    const gap=Math.max(40,Math.min(60,28*WORLD.height/world.clientHeight));
    let goal, prediction;
    try {
      if(direction){
        prediction={room,...P.steer(scene,at(G.playerId),direction,now)};
        goal=prediction.to;
      }else{
      goal=targetPlayerId?P.approach(scene,at(G.playerId),at(targetPlayerId),gap):P.destination(scene,point);
      if(!goal){cancelQueuedAction();return;}
      if(!keepAction&&P.distance(at(G.playerId),goal)<3)return;
      const previous=motions.get(G.playerId),continuing=previous&&now<previous.startedAt+previous.duration;
      prediction={room,...P.plan(scene,at(G.playerId),goal,now,continuing)};
      }
    } catch {cancelQueuedAction();toast('There is no free space at that destination.','warning');return;}
    lastDispatch=now;latestRequest=G.playerId+':'+(++request);
    motions.set(G.playerId,prediction);schedule();
    clearTimeout(pendingTimer);
    pendingTimer=setTimeout(()=>{
      restoreRoomPosition();
      toast('Movement could not be confirmed. Try again.','warning');
    },4000);
    socket.emit('walk_in_room',{roomId:G.roomId,playerId:G.playerId,room,point:goal,direction,targetPlayerId,gap,requestId:latestRequest});
  }

  function restoreRoomPosition() {
    clearPending();
    cancelQueuedAction();
    cancelInteract();
    resetGait(actors.get(G.playerId));
    const confirmed=authoritative.get(G.playerId);
    if(confirmed){
      motions.set(G.playerId,confirmed);

    }
    schedule();
  }

  function syncCrew() {
    const crew=(G.roomPlayers[room]||[]).filter(p=>p.isAlive!==false&&!p.inTransit);
    if(!crew.some(p=>p.id===G.playerId))crew.push({id:G.playerId,name:G.playerName,isAlive:true});
    const positions=P.spawnPositions(scene,crew.map(p=>p.id)),ids=new Set(crew.map(p=>p.id));
    actors.forEach((button,id)=>{if(!ids.has(id)){button.remove();actors.delete(id);motions.delete(id);authoritative.delete(id);}});
    crew.forEach(p=>{
      const snapshot=normalize(p.interior);
      const known=authoritative.get(p.id);
      if(snapshot&&(known?.serverStartedAt==null||snapshot.serverStartedAt>known.serverStartedAt)){
        authoritative.set(p.id,snapshot);
        if(p.id!==G.playerId||(!latestRequest&&!dispatchTimer))reconcile(p.id,snapshot);
      }
      if(!motions.has(p.id)){
        const initial={room,to:positions[p.id],path:[positions[p.id]],duration:0,startedAt:0};
        motions.set(p.id,initial);authoritative.set(p.id,initial);
      }
      let button=actors.get(p.id);
      if(!button){
        button=document.createElement('button');button.type='button';
        button.className='interior-person'+(p.id===G.playerId?' is-self':'');
        button.dataset.playerId=p.id;button.dataset.facing='front';button.dataset.step='0';
        button.facing='front';button.sideLeft=false;button.lookX='0px';button.isOffscreen=false;button.lastPoint=null;button.lastSampleAt=0;
        button.stride=0;button.stepIndex=0;button.wasWalking=false;button.driveX=0;button.driveY=0;button.movingUntil=0;button.stepDirty=false;button.facingAt=0;
        button.style.left=button.style.top='0px';
        const suit=document.createElement('span');suit.className='interior-suit';suit.setAttribute('aria-hidden','true');
        const label=document.createElement('span');label.className='interior-name';
        const full=document.createElement('span');full.className='interior-fullname';full.setAttribute('aria-hidden','true');
        const target=document.createElement('span');target.className='interior-person-hit';target.setAttribute('aria-hidden','true');
        button.append(target,suit,label,full);button.onclick=()=>{if(p.id===G.playerId){hit.focus({preventScroll:true});}else selectPlayer(p.id);};
        actors.set(p.id,button);world.append(button);
      }
      const cosmetic=G.players.find(m=>m.id===p.id);
      const seat=cosmetic?.crewSeat??p.crewSeat??0;
      const idle=idleDelayFor(p.id,seat);
      if(button.style.getPropertyValue('--idle-delay')!==idle)button.style.setProperty('--idle-delay',idle);
      const skin=String(cosmetic?.look||'0000')+'|'+String(cosmetic?.crewSeat??'')+'|'+Boolean(window.crewSprite);
      if(button.dataset.skin!==skin){button.querySelector('.interior-suit').innerHTML=flightSuit('inherit',p.id,cosmetic);button.dataset.skin=skin;}
      const label=(p.name||'Crew')+(p.id===G.playerId?' (you)':'');
      const words=(p.name||'Crew').trim().split(/\s+/),number=(p.name||'').match(/\d+$/)?.[0];
      button.querySelector('.interior-name').textContent=p.id===G.playerId?'You':words[0]+(words.length>1&&number?' '+number:'');
      button.querySelector('.interior-fullname').textContent=label;button.dataset.fullName=label;
      button.setAttribute('aria-label',p.id===G.playerId?'Your position: '+(p.name||'Crew')+'. Focus room floor':'Select '+(p.name||'crew member'));
      button.style.setProperty('--crew-color',playerColorById(p.id));
    });

  }

  function build() {
    view.getAnimations({subtree:true}).forEach(a=>a.cancel());
    clearTimeout(interactTimer);interactTimer=0;
    actors.clear();objects.clear();cullItems=[];view.replaceChildren();queuedAction=null;selectedPlayer=null;selectedBody=null;
    roomTitle.textContent = nameOf(room);
    walkHint.textContent = 'WASD / Arrows / Touch';
    floor=document.createElement('div');floor.className='interior-floor';floor.dataset.sector=room;
    previousFrame=slowFrames=0;
    world=document.createElement('div');world.className='interior-world';world.innerHTML=deck();
    const links=G.map.adjacency?.[room]||[];
    const terrain=Habitat.paint(scene,links);
    if(terrain){world.prepend(terrain);world.classList.add('painted');}
    const env=Habitat.ambient?.(scene,links);
    if(env){world.append(env.layer);cullItems.push(...env.items);}
    world.querySelectorAll('.rigid-insert').forEach((node,i)=>{
      const e=scene.equipment[i];
      if(e&&node.parentElement)cullItems.push({el:node.parentElement,x:e.x,y:e.y,w:e.w,h:e.h});
    });
    housings=Habitat.housings(scene,world);
    Pilot.mount(world,room,scene);
    hit=document.createElement('div');hit.tabIndex=0;hit.setAttribute('role','group');hit.className='interior-walk-surface';
    hit.setAttribute('aria-label','Room floor. Steer with WASD, arrow keys or touch controls.');
    world.append(hit);
    goalMark=document.createElement('span');goalMark.className='interior-goal';goalMark.setAttribute('aria-hidden','true');goalMark.hidden=true;
    world.append(goalMark);
    floor.append(world);view.append(floor);placeRoomHeader();
    context=document.createElement('div');context.className='interior-context';context.hidden=true;world.append(context);
    veil=buildVeil();world.append(veil);
  }
  // Stepped pixel visibility cutout matching server/Visibility.js radius (165 world units).
  function buildVeil(){
    const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
    el.setAttribute('class','emergency-veil');
    el.setAttribute('viewBox','0 0 2800 1400');
    el.setAttribute('preserveAspectRatio','xMidYMid meet');
    el.setAttribute('shape-rendering','crispEdges');
    el.setAttribute('aria-hidden','true');
    el.setAttribute('hidden','');
    el.style.display='none';
    const stepCircle=(cx,cy,r,step=14)=>{
      let d='';
      for(let y=-r;y<r;y+=step){
        const h=Math.min(step,r-y);
        const hw=Math.round(Math.sqrt(Math.max(0,r*r-(y+h/2)*(y+h/2)))/step)*step;
        if(hw<=0)continue;
        d+=`M${cx-hw} ${cy+y}h${hw*2}v${h}h-${hw*2}Z`;
      }
      return d;
    };
    const outer='M0 0H2800V1400H0Z'+stepCircle(1400,700,165,12);
    const mid=stepCircle(1400,700,165,12)+stepCircle(1400,700,126,12);
    el.innerHTML=`<path fill="#030712" fill-opacity="0.93" fill-rule="evenodd" d="${outer}"/><path fill="#030712" fill-opacity="0.38" fill-rule="evenodd" d="${mid}"/>`;
    return el;
  }

  function render() {
    if(!open)return;
    if(G.phase!=='gameplay'||!G.isAlive||!screen.classList.contains('active')){close(false);return;}
    const changed=room!==G.currentRoom||scene?.mapId!==G.map.id;
    if(changed){room=G.currentRoom;scene=P.layout(room,G.map.id);motions.clear();authoritative.clear();clearPending();build();}
    syncCrew();syncSelfAction();syncObjects();position();
  }
  function enter() {
    if(G.isMoving||!G.isAlive||G.phase!=='gameplay')return;
    const wasOpen=open;
    screen.scrollLeft=0;screen.classList.add('room-exploring');open=true;view.hidden=false;roomHeader.hidden=false;
    render();
    map.style.visibility='hidden';
    if(!wasOpen && !isChatOpen()) hit?.focus({preventScroll:true});
  }
  function cancelQueuedAction() {
    if(!queuedAction)return;
    queuedAction=null;
    clearTimeout(dispatchTimer);dispatchTimer=0;
    walkHint.textContent='WASD / Arrows / Touch';
  }
  function reset() {
    G.isRepairing = false;
    hideFixProgress();
    close(false);
    clearRoomMotion();
  }
  // Fixed equipment only. Never cache occupancy, bodies or role information.
  const previews = new Map();
  function preview(room, mapId, instance = 'mini') {
    const key = mapId + ':' + room;
    if (instance !== 'mini') return deck(P.layout(room, mapId), instance);
    if (!previews.has(key)) previews.set(key, deck(P.layout(room, mapId), instance));
    return previews.get(key);
  }

  function act(action){
    if(action==='interact')return interact();
    if(action==='repair'){syncSelfAction();schedule();return actors.get(G.playerId)?.dataset.action==='repair';}
    cancelInteract();
    return false;
  }
  window.RoomExplorer={steer:dir=>walk(null,null,false,dir),open:enter,close,reset,render,reposition:()=>{if(open){position();schedule();}},preview,positionOf,bearing:bearingInfo,canAt,nearby,nearbyBodies,goToAction,cancelQueuedAction,select:selectPlayer,bodyPoint,interact,act,cancelInteract,idleDelay:idleDelayFor,targetFor:action=>nearby(action).find(p=>p.id===selectedPlayer)||nearby(action)[0],bodyTargetFor:action=>nearbyBodies(action).find(b=>b.bodyId===selectedBody)||nearbyBodies(action)[0]};
  window.addEventListener('game-actions-rendered',()=>{if(open){syncSelfAction();syncObjects();renderContext();schedule();}});
  window.addEventListener('station-rendered',render);
  window.addEventListener('resize',position);
  placeRoomHeader();
  desktopLayout.addEventListener('change', () => {
    placeRoomHeader();
    position();
  });
  const roomResize = new ResizeObserver(position);
  roomResize.observe(map);
  roomResize.observe(actionDock);
  new MutationObserver(()=>{
    if(G.phase!=='gameplay')suspended=false;
    if(!screen.classList.contains('active')||screen.inert){if(open)suspended=G.phase==='gameplay';close(false);}
    else if(suspended){suspended=false;enter();}
  }).observe(screen,{attributes:true,attributeFilter:['class','inert']});
  function clearRoomMotion(){motions.clear();authoritative.clear();clearPending();resetAllActorAnimations(true);}
  socket.on('phase_changed', data => { if (data.phase !== 'gameplay') reset(); });
  socket.on('disconnect',()=>{G.isRepairing=false;hideFixProgress();restoreRoomPosition();syncSelfAction();});
  socket.on('move_started',()=>{close(false);clearRoomMotion();});
  socket.on('meeting_started',()=>{cancelInteract();syncSelfAction();schedule();});
  socket.on('vent_completed',()=>{
    clearRoomMotion();
    if(!open || !G.isAlive)return;
    render();
    hit?.focus({preventScroll:true});
    const suit=actors.get(G.playerId)?.querySelector('.interior-suit');
    if(suit&&!reduced())suit.animate([{translate:'0 15px',opacity:0},{translate:'0 0',opacity:1}],{duration:240,easing:'steps(15)'});
  });
  socket.on('room_moved',()=>{if(!G.isMoving&&G.phase==='gameplay'&&screen.classList.contains('active'))enter();});
  socket.on('move_completed',()=>{if(G.phase==='gameplay'&&screen.classList.contains('active'))enter();});
  socket.on('room_walk',data=>{
    if(!G.map||data.room!==G.currentRoom)return;
    const member=(G.roomPlayers[G.currentRoom]||[]).find(p=>p.id===data.playerId&&p.isAlive!==false);
    if(!member)return;
    const snapshot={...data,receivedAt:clockNow()};
    const motion=normalize(snapshot,P.layout(G.currentRoom,G.map.id),G.currentRoom);if(!motion)return;
    // Never let a delayed packet replace the last known stop, including
    // while the station view is open and there is no actor on the floor.
    const last=member.interior;
    if(last?.room===data.room&&(last.startedAt>data.startedAt||
      (last.startedAt===data.startedAt&&data.requestId&&last.requestId===data.requestId)))return;
    if(room===G.currentRoom&&(authoritative.get(data.playerId)?.serverStartedAt||0)>motion.serverStartedAt)return;
    member.interior=snapshot;
    if(!scene||room!==G.currentRoom||!actors.has(data.playerId))return;
    authoritative.set(data.playerId,motion);
    if(data.playerId===G.playerId){
      if(motion.steering)cancelInteract();
      if(dispatchTimer || (latestRequest&&data.requestId!==latestRequest))return;
      latestRequest='';clearTimeout(pendingTimer);
    }
    if(motion.steering){
      reconcile(data.playerId,motion);
      schedule();
      return;
    }
    const now=clockNow();
    const previous=motions.get(data.playerId),shown=previous?P.sample(previous,now):motion.path[0];
    const remaining=Math.max(80,motion.duration-(now-motion.startedAt));
    const predictionAge=data.playerId===G.playerId?now-(previous?.startedAt||now):0;
    const visual={...motion,path:P.route(scene,shown,motion.to),startedAt:now,duration:remaining,leadIn:Math.max(0,(motion.leadIn||0)-predictionAge)};
    motions.set(data.playerId,visual);schedule();
  });
  socket.on('room_walk_rejected',data=>{
    if(!latestRequest||data.requestId!==latestRequest)return;
    restoreRoomPosition();
    toast(data.message||'Cannot walk now','warning');
  });
})();
