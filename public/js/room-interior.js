(() => {
  const P = window.RoomPaths;
  const screen = document.getElementById('screen-game');
  const map = document.getElementById('station-map');
  const view = document.createElement('section');
  view.id = 'room-interior'; view.hidden = true;
  view.setAttribute('aria-label', 'Room interior'); screen.append(view);
  const ownsEscape=()=>!G.activeTaskId&&!G.pendingTaskId&&!screen.classList.contains('console-open')&&!document.querySelector('#minigame-modal:not(.hidden),.action-picker-overlay,#game-exit-dialog:not(.hidden),#mission-actions[open],#sabotage-panel:not(.hidden),#chat-panel[open],#evidence-overlay:not([hidden])');
  view.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented&&ownsEscape()){event.preventDefault();event.stopPropagation();close();}});
  const motions = new Map(), authoritative = new Map(), actors = new Map();
  const objects=new Map();
  let selectedPlayer=null,selectedBody=null,context,queuedAction=null,actionSignature='';
  let open = false, suspended = false, room = '', scene, world, floor, hit, pathLine, goalMark, cursorMark, hoverMark, previewLine;
  let pointerGoal=null, lastPreviewAt=0, previewDirty=false;
  let frame = 0, request = 0, latestRequest = '', pendingTimer, dispatchTimer, lastDispatch = 0, cursor;
  const svgNS = 'http://www.w3.org/2000/svg';
  const nameOf = name => name === 'Communications' ? 'Comms' : name;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    const outline = ring ? 'M110 30H1090Q1180 30 1180 120V480Q1180 570 1090 570H110Q20 570 20 480V120Q20 30 110 30Z' : 'M85 30H1115L1180 95V505L1115 570H85L20 505V95Z';
    const walkZone = ring
      ? 'M110 58H1090A62 62 0 0 1 1152 120V480A62 62 0 0 1 1090 542H110A62 62 0 0 1 48 480V120A62 62 0 0 1 110 58Z'
      : 'M82 58H1118L1152 92V508L1118 542H82L48 508V92Z';
    const ribs = ring ? '<path d="M133 41Q60 110 60 300T133 559M1067 41q73 69 73 259t-73 259"/>' : '<path d="M40 115l65 -65h990l65 65M40 485l65 65h990l65 -65"/>';
    const material='room-'+geometry.mapId+'-'+geometry.room.toLowerCase()+'-'+instance;
    const seams = ring
      ? 'M100 128Q122 106 166 106H1034Q1078 106 1100 128M100 472Q122 494 166 494H1034Q1078 494 1100 472M264 106Q230 178 225 224m0 152q5 46 39 118M936 106q34 72 39 118m0 152q-5 46-39 118'
      : 'M104 118l22-22h948l22 22M104 482l22 22h948l22-22M414 96v95l-20 20v29m0 120v29l20 20v95M786 96v95l20 20v29m0 120v29l-20 20v95';
    const floor = instance === 'full' ? `<path class="deck-walk-zone" d="${walkZone}"/><path class="deck-seams" d="${seams}"/><path class="deck-edge-lights" d="M176 70h28m792 0h28M176 530h28m792 0h28"/>` : '';
    return `<svg class="interior-deck" viewBox="0 0 1200 600" aria-hidden="true" style="--deck-fill:url(#${material}-deck);--walk-fill:url(#${material}-floor);--fitting-fill:url(#${material}-fitting)">
      <defs><linearGradient id="${material}-deck" x2="0" y2="1"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface-sunken)"/></linearGradient>
      <linearGradient id="${material}-fitting" x2="0" y2="1"><stop stop-color="var(--surface2)"/><stop offset="1" stop-color="var(--surface-raised)"/></linearGradient>
      ${floor ? `<radialGradient id="${material}-floor" r=".72"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface)"/></radialGradient>` : ''}</defs>
      <path class="deck-hull" d="${outline}"/><path class="deck-ribs" d="${outline}"/>${floor}
      <g class="deck-construction">${ribs}<path d="M300 42v20m300 -20v20m300 -20v20M300 538v20m300 -20v20m300 -20v20"/></g>
      <g class="deck-services"><path d="M155 66h150m590 0h150M155 534h150m590 0h150"/><path class="deck-drains" d="M156 530v8m9 -8v8m9 -8v8m9 -8v8m834 -8v8m9 -8v8m9-8v8m9-8v8"/></g>${geometry.equipment.map(fitting).join('')}</svg>`;
  }

  function objectArt(record) {
    const wrap=(content,box='0 0 80 64')=>`<svg viewBox="${box}" aria-hidden="true">${content}</svg>`;
    if(record.action==='exit')return wrap('<path class="object-shadow" d="M8 25h96v27H8Z"/><path class="airlock-frame" d="M7 8h98l5 6v30l-5 6H7l-5 -6V14Z"/><path class="airlock-recess" d="M13 16h86v27H13Z"/><g class="airlock-leaf leaf-left"><path d="M15 17h39v24H15Z"/><path class="object-seam" d="M25 22h19m-19 13h19"/></g><g class="airlock-leaf leaf-right"><path d="M58 17h39v24H58Z"/><path class="object-seam" d="M68 22h19m-19 13h19"/></g><path class="airlock-light" d="M32 10h48"/><path class="airlock-threshold" d="M19 49h74l9 8H10Z"/><path class="object-seam" d="M31 50l-5 6m18 -6l-2 6m28 -6l2 6m12 -6l5 6"/><path class="airlock-lock" d="M52 29v-4a4 4 0 0 1 8 0v4m-10 0h12v9H50Z"/>','0 0 112 64');
    if(record.body)return wrap('<ellipse class="body-contact" cx="40" cy="38" rx="33" ry="9"/><ellipse class="body-selection" cx="40" cy="38" rx="36" ry="13"/><path class="body-trace" d="M12 39q12 13 43 3m9 -4h8"/><g transform="rotate(-12 40 28)"><path class="suit-pack" d="M26 16h25v9H26Z"/><path class="suit-body" d="M29 24l-12 2l-9 -6l-4 6l11 9l17 -1l13 2l6 7l6 -4l-6 -13Z"/><path class="suit-body" d="M50 19q22 -6 24 8q2 14 -17 13l-10 -5Z"/><path class="suit-visor" d="M59 22q13 -2 13 6t-13 7q-5 -7 0 -13Z"/><path class="suit-reflection" d="M64 24l4 1"/><path class="suit-seam" d="M31 25l-3 8m15 -7l-2 8M12 24l-3 5"/><path class="body-arm" d="M38 28l-4 10l-10 1"/></g>','0 0 80 56');
    if(record.action==='vent')return wrap('<ellipse class="object-shadow" cx="40" cy="43" rx="35" ry="13"/><path class="vent-rim" d="M15 16h50q11 0 11 12v13q0 11 -11 11H15Q4 52 4 41V28q0 -12 11 -12Z"/><path class="vent-well" d="M17 22h46q6 0 6 7v11q0 6 -6 6H17q-6 0 -6 -6V29q0 -7 6 -7Z"/><path class="vent-slats" d="M20 23v22m10 -22v22m10 -22v22m10 -22v22m10 -22v22"/><path class="vent-handle" d="M33 17v-4h14v4"/><circle class="object-bolt" cx="10" cy="34" r="2"/><circle class="object-bolt" cx="70" cy="34" r="2"/>');
    if(record.action==='meeting')return wrap('<ellipse class="object-shadow" cx="40" cy="45" rx="24" ry="9"/><path class="alarm-mount" d="M19 15l10 -7h22l10 7v29l-10 9H29l-10 -9Z"/><circle class="alarm-ring" cx="40" cy="30" r="18"/><circle class="alarm-switch" cx="40" cy="30" r="11"/><path class="alarm-guard" d="M25 17l30 26M25 43l30 -26"/><path class="alarm-mark" d="M40 25v7m0 3v1"/>');
    if(record.action==='camera')return wrap('<ellipse class="object-shadow" cx="40" cy="50" rx="24" ry="6"/><path class="device-plinth" d="M25 45h30l6 9H19Z"/><path class="device-arm" d="M41 46V32l-12 -8"/><path class="device-shell" d="M15 13l38 -4l9 8l-5 16l-40 -3Z"/><path class="device-lens" d="M53 11l14 3l-5 20l-13 -3Z"/><circle class="device-light" cx="24" cy="21" r="2"/>');
    if(record.action==='inspect')return wrap('<ellipse class="object-shadow" cx="40" cy="49" rx="23" ry="7"/><path class="device-plinth" d="M24 44h29l8 10H17Z"/><path class="device-arm" d="M33 43l7 -11"/><circle class="device-shell" cx="45" cy="23" r="17"/><circle class="device-lens" cx="45" cy="23" r="11"/><path class="device-reticle" d="M45 15v5m0 6v5m-8 -8h5m6 0h5"/>');
    if(record.action==='fix')return wrap('<ellipse class="object-shadow" cx="40" cy="48" rx="29" ry="8"/><path class="repair-case" d="M12 30l10 -12h37l10 12l-5 20H16Z"/><path class="device-shell" d="M22 33h38v11H22Z"/><path class="repair-tool" d="M29 34l17 -16q-1 -9 9 -9l-5 6l4 5l7 -4q0 9 -9 9L36 41Z"/><path class="object-seam" d="M20 47h10m20 0h10"/>');
    return wrap('<ellipse class="object-shadow" cx="40" cy="51" rx="24" ry="6"/><path class="device-plinth" d="M23 45h34l6 10H17Z"/><path class="device-arm" d="M39 44V30"/><path class="device-shell" d="M16 10h48l5 23l-8 7H19l-8 -7Z"/><path class="device-display" d="M22 16h36l3 14H19Z"/><path class="device-trace" d="M26 25h6l4 -5l5 7l4 -4h9"/><path class="device-keys" d="M23 34h6m6 0h6m6 0h6"/>');
  }

  function position() {
    if (!open) return;
    const r=map.getBoundingClientRect(), s=screen.getBoundingClientRect();
    Object.assign(view.style,{left:r.left-s.left+'px',top:r.top-s.top+'px',width:r.width+'px',height:r.height+'px'});
    if (floor && world) {
      const {paddingLeft,paddingRight,paddingTop,paddingBottom}=getComputedStyle(floor);
      const width=floor.clientWidth-parseFloat(paddingLeft)-parseFloat(paddingRight);
      const height=floor.clientHeight-parseFloat(paddingTop)-parseFloat(paddingBottom);
      const scale=Math.min(width/1200,height/600);
      world.style.width=1200*scale+'px'; world.style.height=600*scale+'px';
      world.style.setProperty('--room-scale',scale);
      draw();
    }
  }

  function clearPending() {clearTimeout(pendingTimer);clearTimeout(dispatchTimer);latestRequest='';}
  function close(focus=true) {
    queuedAction=null;
    open=false;view.hidden=true;map.style.visibility='';cancelAnimationFrame(frame);frame=0;
    if(screen.classList.contains('room-exploring'))screen.classList.remove('room-exploring');
    view.getAnimations({subtree:true}).forEach(a=>a.cancel());
    if(focus)map.querySelector('.current')?.focus({preventScroll:true});
  }

  function normalize(data,geometry=scene,expectedRoom=room) {
    if(!data || data.room!==expectedRoom || !P.pointValid(geometry,data.to) || !Array.isArray(data.path) || !data.path.length || data.path.length>250 || !Number.isFinite(data.duration) || data.duration<0 || !Number.isFinite(data.startedAt) || data.path.some(p=>!P.pointValid(geometry,p)))return null;
    const age=Math.max(0,(data.sentAt??data.startedAt)-data.startedAt)+Math.max(0,Date.now()-(data.receivedAt??Date.now()));
    return {...data,serverStartedAt:data.startedAt,startedAt:Date.now()-age};
  }
  function at(id) {return P.sample(motions.get(id));}
  function positionOf(id) {
    const geometry=P.layout(G.currentRoom,G.map?.id),crew=(G.roomPlayers[G.currentRoom]||[]).filter(p=>p.isAlive!==false);
    const member=crew.find(p=>p.id===id);
    if(!member||member.inTransit)return null;
    if(room===G.currentRoom&&motions.has(id))return P.sample(motions.get(id));
    const snapshot=normalize(member.interior,geometry,G.currentRoom);
    return snapshot?P.sample(snapshot):P.spawnPositions(geometry,crew.map(p=>p.id))[id];
  }
  function canAt(action,point) {
    const geometry=P.layout(G.currentRoom,G.map?.id),accepted=room===G.currentRoom?authoritative.get(G.playerId):null;
    return G.isAlive&&G.phase==='gameplay'&&!G.isMoving&&!G.activeTaskId&&!G.pendingTaskId&&!G.isRepairing&&P.inReach(geometry,positionOf(G.playerId),point,action)&&(!accepted||P.inReach(geometry,P.sample(accepted),point,action));
  }
  function nearby(action) {
    return (G.roomPlayers[G.currentRoom]||[]).filter(p=>p.id!==G.playerId&&p.isAlive!==false&&!p.inTransit&&(action!=='kill'||!G.teammates.includes(p.id))&&canAt(action,positionOf(p.id))).sort((a,b)=>P.distance(positionOf(G.playerId),positionOf(a.id))-P.distance(positionOf(G.playerId),positionOf(b.id)));
  }
  function bodyPoint(body) {return body.position||P.project(P.layout(G.currentRoom,G.map?.id),{x:600,y:300});}
  function nearbyBodies(action) {return G.visibleBodies.filter(b=>b.room===G.currentRoom&&!b.reported&&canAt(action,bodyPoint(b))).sort((a,b)=>P.distance(positionOf(G.playerId),bodyPoint(a))-P.distance(positionOf(G.playerId),bodyPoint(b)));}
  function goToAction(action,target,run) {
    if(!G.isAlive||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing)return;
    const geometry=P.layout(G.currentRoom,G.map.id);
    const point=action==='task'?P.taskPoint(geometry,target):P.actionPoint(geometry,action,target);
    if(canAt(action,point)){run();return;}
    if(!open)enter();
    walk(point,null,true);
    queuedAction={room:G.currentRoom,point,action,run};
    view.querySelector('.interior-hint').textContent='Walking to '+(action==='task'?'task station':action==='exit'?nameOf(target):action==='vent'?'vent':action+' console');
    schedule();
  }
  function selectPlayer(id) {
    queuedAction=null;
    selectedPlayer=id;selectedBody=null;
    const kind=G.role==='parasite'?'kill':G.variant==='medic'?'protect':null;
    if(!kind||!canAt(kind,positionOf(id)))walk(null,id);
    renderContext();
  }
  function renderContext() {
    if(!open||!context)return;
    let point=null,label='',action='',run;
    const person=(G.roomPlayers[G.currentRoom]||[]).find(p=>p.id===selectedPlayer&&p.isAlive!==false&&!p.inTransit);
    if(person){
      point=positionOf(person.id);
      if(G.role==='parasite'&&!G.teammates.includes(person.id)&&canAt('kill',point)&&!G.killCooldown){label='Kill';action='kill';run=()=>doKill(person.id);}
      else if(G.variant==='medic'&&!G.medicUsed&&canAt('protect',point)){label='Protect';action='protect';run=()=>doProtect(person.id);}
    }
    const body=G.visibleBodies.find(b=>b.bodyId===selectedBody&&!b.reported&&b.room===G.currentRoom);
    if(body){point=bodyPoint(body);if(canAt('report',point)){label='Report';action='report';run=()=>reportBody(body.bodyId);}}
    actors.forEach((button,id)=>{button.classList.toggle('is-selected',id===selectedPlayer);button.classList.toggle('in-attack-range',G.role==='parasite'&&nearby('kill').some(p=>p.id===id));});
    objects.forEach(o=>o.button.classList.toggle('is-selected',!!o.body&&o.body.bodyId===selectedBody));
    context.hidden=!run;
    if(!run)return;
    let button=context.querySelector('button');
    if(!button){button=document.createElement('button');button.type='button';button.className='btn';context.append(button);}
    button.dataset.action=action;button.textContent=label;button.setAttribute('aria-label',label+' '+(person?.name||body?.playerName||'body'));button.onclick=run;
    let clean=context.querySelector('[data-action="clean"]');
    if(body&&G.variant==='janitor'&&!G.janitorUsed&&canAt('clean',point)){
      if(!clean){clean=document.createElement('button');clean.type='button';clean.className='btn';clean.dataset.action='clean';context.append(clean);}
      clean.textContent='Clean';clean.onclick=()=>cleanBody(body.bodyId);
    }else clean?.remove();
    context.classList.toggle('is-danger',action==='kill');
    const x=Math.max(100,Math.min(world.clientWidth-100,point.x*world.clientWidth/1200)),y=point.y*world.clientHeight/600;
    context.style.left=x+'px';context.style.top=(world.clientHeight-y<110?y-85:y+48)+'px';
  }
  function syncObjects() {
    if(!open)return;
    const records=[];
    (G.map.adjacency?.[room]||[]).forEach(dest=>records.push({id:'exit:'+dest,targetRoom:dest,point:P.actionPoint(scene,'exit',dest),label:'Exit to '+nameOf(dest),caption:nameOf(dest),run:()=>moveToRoom(dest),action:'exit'}));
    G.tasks.filter(t=>t.room===room&&!t.isFake&&!G.completedTasks.includes(t.id)&&G.role==='human').forEach(t=>records.push({id:'task:'+t.id,point:P.taskPoint(scene,t),label:t.name,caption:'Work',icon:'tasks',run:()=>openTask(t),action:'task'}));
    records.push({id:'meeting',point:P.actionPoint(scene,'meeting'),label:'Meeting',icon:'bell',run:()=>{if(canAt('meeting',P.actionPoint(scene,'meeting')))callMeeting();else goToAction('meeting',null,()=>toast('At the emergency panel. Press Meeting to call.','info'));},action:'meeting'});
    if(G.role==='parasite'&&(G.map.vents||[]).some(v=>v.a===room||v.b===room))records.push({id:'vent',point:P.actionPoint(scene,'vent'),label:'Vent',icon:'vent',run:()=>document.getElementById('btn-vent')?.click(),action:'vent'});
    if(G.role==='human'&&room==='Security')records.push({id:'camera',point:P.actionPoint(scene,'camera'),label:'Cameras',icon:'camera',run:useCamera,action:'camera'});
    if(G.variant==='detective'&&!G.detectiveUsed)records.push({id:'inspect',point:P.actionPoint(scene,'inspect'),label:'Inspect',icon:'inspect',run:inspectRoom,action:'inspect'});
    if(G.activeSabotage&&G.role==='human'&&{lights:'Lab',reactor:'Reactor',doors:'Security',comms:'Communications'}[G.activeSabotage.type]===room)records.push({id:'fix',point:P.actionPoint(scene,'fix'),label:'Repair',icon:'fix',run:fixSabotage,action:'fix'});
    G.visibleBodies.filter(b=>b.room===room&&!b.reported).forEach(b=>records.push({id:'body:'+b.bodyId,body:b,point:bodyPoint(b),label:'Body: '+(b.playerName||b.victimName||b.bodyName||'Unknown crew'),caption:'Body',action:'report',run:()=>{queuedAction=null;selectedBody=b.bodyId;selectedPlayer=null;if(!canAt('report',bodyPoint(b)))walk(bodyPoint(b));renderContext();}}));
    const ids=new Set(records.map(r=>r.id));
    objects.forEach((value,key)=>{if(!ids.has(key)){value.button.remove();objects.delete(key);}});
    records.forEach((record,index)=>{
      let stored=objects.get(record.id);
      if(!stored){const button=document.createElement('button');button.type='button';button.className='interior-object';stored={button};objects.set(record.id,stored);world.append(button);}
      Object.assign(stored,record);
      const button=stored.button;button.dataset.object=record.id;button.dataset.action=record.action;button.setAttribute('aria-label',record.label);button.title=record.label;
      const locked=record.action==='exit'&&!!(G.doors[room]||G.doors[record.targetRoom]);
      button.disabled=!!G.isRepairing||!!G.activeTaskId||!!G.pendingTaskId||G.isMoving||locked;
      button.classList.toggle('is-locked',locked);button.dataset.room=record.targetRoom||'';
      button.dataset.edge=record.action==='exit'?(record.point.x<100?'left':record.point.x>1100?'right':record.point.y<100?'top':'bottom'):'';
      if(locked)button.title='Door locked: '+nameOf(record.targetRoom);
      const art=objectArt(record);
      if(stored.art!==art){button.innerHTML=art;const label=document.createElement('span');label.className='object-caption';button.append(label);stored.art=art;}
      button.querySelector('.object-caption').textContent=record.caption||record.label;
      if(record.action==='task' || record.action==='vent') button.classList.add('has-floor-label');
      if(record.body){const id=record.body.playerId||G.players.find(p=>p.name===(record.body.playerName||record.body.victimName||record.body.bodyName))?.id;button.style.setProperty('--crew-color',id?playerColorById(id):'var(--text3)');}
      button.style.left=record.point.x/12+'%';button.style.top=record.point.y/6+'%';
      const nearbyObjects=records.slice(0,index).filter(r=>!r.body&&!record.body&&P.distance(r.point,record.point)<35).length;
      const inward=record.point.x>600?-1:1;
      button.style.setProperty('--object-offset',nearbyObjects*48*inward+'px');
      button.onclick=record.run;
    });
  }
  function floorPoint(event) {
    const r=world.getBoundingClientRect();
    return {x:(event.clientX-r.left)*1200/r.width,y:(event.clientY-r.top)*600/r.height};
  }
  function pick(point) {return P.destination(scene,point,Math.min(16,5*1200/world.clientWidth));}
  function previewPointer(event) {
    const point=floorPoint(event),goal=pick(point);
    pointerGoal=goal;hoverMark.hidden=false;
    hoverMark.style.left=(goal||point).x/12+'%';hoverMark.style.top=(goal||point).y/6+'%';
    hoverMark.classList.toggle('is-blocked',!goal);hit.classList.toggle('is-blocked',!goal);
    previewDirty=!!goal;
    if(!goal)previewLine.setAttribute('d','');
    schedule();
  }
  function clearPreview() {pointerGoal=null;previewDirty=false;hoverMark.hidden=true;previewLine.setAttribute('d','');hit.classList.remove('is-blocked');}

  function schedule() {if(open&&!frame)frame=requestAnimationFrame(draw);}
  function placeNames() {
    const w=world.clientWidth,h=world.clientHeight,placed=[];
    const bodies=[...actors.keys()].map(id=>{const m=motions.get(id),p=P.sample(m);return {left:p.x*w/1200-17,right:p.x*w/1200+17,top:p.y*h/600-28,bottom:p.y*h/600+15};});
    const worldBox=world.getBoundingClientRect();
    objects.forEach(o=>{if(o.action==='exit'){for(const node of [o.button,o.button.querySelector('.object-caption')]){const b=node.getBoundingClientRect();(node===o.button?bodies:placed).push({left:b.left-worldBox.left,right:b.right-worldBox.left,top:b.top-worldBox.top,bottom:b.bottom-worldBox.top});}}});
    const collides=(a,b)=>a.left<b.right+4&&a.right>b.left-4&&a.top<b.bottom+3&&a.bottom>b.top-3;
    [...actors].sort(([a],[b])=>a===G.playerId?-1:b===G.playerId?1:0).forEach(([id,button])=>{
      const label=button.querySelector('.interior-name'),m=motions.get(id),p=P.sample(m);
      const x=p.x*w/1200,y=p.y*h/600,lw=label.offsetWidth,lh=label.offsetHeight;
      const options=[[0,44],[0,-25],[-lw/2-28,16],[lw/2+28,16],[0,64],[0,-45],[-lw/2-28,44],[lw/2+28,44],[0,84],[-lw/2-28,-6],[lw/2+28,-6],[0,-65]];
      let best=options[0],score=Infinity;
      for(const [ox,oy] of options){
        const box={left:x+ox-lw/2,right:x+ox+lw/2,top:y-24+oy,bottom:y-24+oy+lh};
        const penalty=placed.filter(b=>collides(box,b)).length*10+bodies.filter(b=>collides(box,b)).length*5+(box.left<0||box.right>w||box.top<0||box.bottom>h?20:0);
        if(penalty<score){best=[ox,oy];score=penalty;}if(!penalty)break;
      }
      label.style.setProperty('--name-x',best[0]+'px');label.style.setProperty('--name-y',best[1]+'px');
      placed.push({left:x+best[0]-lw/2,right:x+best[0]+lw/2,top:y-24+best[1],bottom:y-24+best[1]+lh});
    });
  }
  function draw() {
    cancelAnimationFrame(frame);frame=0;
    if(!open||!world)return;
    const now=Date.now();let moving=false;
    actors.forEach((button,id)=>{
      const m=motions.get(id);if(!m)return;
      const walking=now<m.startedAt+m.duration;
      const point=P.sample(m,now);
      button.style.left=point.x/12+'%';button.style.top=point.y/6+'%';
      button.classList.toggle('near-top',point.y*world.clientHeight/600<62);
      button.classList.toggle('near-left',point.x*world.clientWidth/1200<100);
      button.classList.toggle('near-right',(1200-point.x)*world.clientWidth/1200<100);
      button.classList.toggle('is-walking',walking&&!reduced());
      if(walking)moving=true;
      if(id===G.playerId){
        goalMark.hidden=!walking;goalMark.style.left=m.to.x/12+'%';goalMark.style.top=m.to.y/6+'%';
        pathLine.setAttribute('d',walking&&!reduced()?'M'+m.path.map(p=>p.x+','+p.y).join('L'):'');
      }
    });
    placeNames();
    objects.forEach(o=>o.button.classList.toggle('is-near',canAt(o.action,o.point)));
    renderContext();
    const signature=[nearby('kill')[0]?.id,nearby('protect')[0]?.id,nearbyBodies('report')[0]?.bodyId,nearbyBodies('clean')[0]?.bodyId,canAt('fix',P.actionPoint(scene,'fix')),canAt('camera',P.actionPoint(scene,'camera')),G.isRepairing].join(':');
    if(signature!==actionSignature){actionSignature=signature;renderActionBar();}
    if(queuedAction&&queuedAction.room===room&&!latestRequest&&canAt(queuedAction.action,queuedAction.point)){
      const queued=queuedAction;queuedAction=null;view.querySelector('.interior-hint').textContent='Click to walk';queued.run();
    }
    if(pointerGoal&&(previewDirty||now-lastPreviewAt>80)){lastPreviewAt=now;previewDirty=false;previewLine.setAttribute('d','M'+P.route(scene,at(G.playerId),pointerGoal).map(p=>p.x+','+p.y).join('L'));}
    if(moving)schedule();
  }

  function walk(point,targetPlayerId,keepAction=false) {
    if(!keepAction)queuedAction=null;
    if(!open||!G.isAlive||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing||!socket.connected)return;
    clearTimeout(dispatchTimer);
    const delay=Math.max(0,90-(Date.now()-lastDispatch));
    if(delay){dispatchTimer=setTimeout(()=>walk(point,targetPlayerId,keepAction),delay);return;}
    const gap=Math.max(40,Math.min(60,28*1200/world.clientWidth));
    let goal, prediction;
    try {
      goal=targetPlayerId?P.approach(scene,at(G.playerId),at(targetPlayerId),gap):P.destination(scene,point);
      if(!goal||P.distance(at(G.playerId),goal)<3)return;
      const previous=motions.get(G.playerId),continuing=previous&&Date.now()<previous.startedAt+previous.duration;
      prediction={room,...P.plan(scene,at(G.playerId),goal,Date.now(),continuing)};
    } catch {toast('There is no free space at that destination.','warning');return;}
    lastDispatch=Date.now();latestRequest=G.playerId+':'+(++request);
    motions.set(G.playerId,prediction);cursor=goal;schedule();
    clearTimeout(pendingTimer);
    pendingTimer=setTimeout(()=>{
      if(authoritative.has(G.playerId))motions.set(G.playerId,authoritative.get(G.playerId));
      latestRequest='';schedule();toast('Movement could not be confirmed. Try again.','warning');
    },4000);
    socket.emit('walk_in_room',{roomId:G.roomId,playerId:G.playerId,room,point:goal,targetPlayerId,gap,requestId:latestRequest});
  }

  function syncCrew() {
    const crew=(G.roomPlayers[room]||[]).filter(p=>p.isAlive!==false&&!p.inTransit);
    if(!crew.some(p=>p.id===G.playerId))crew.push({id:G.playerId,name:G.playerName,isAlive:true});
    const positions=P.spawnPositions(scene,crew.map(p=>p.id)),ids=new Set(crew.map(p=>p.id));
    actors.forEach((button,id)=>{if(!ids.has(id)){button.remove();actors.delete(id);motions.delete(id);authoritative.delete(id);}});
    crew.forEach(p=>{
      const snapshot=normalize(p.interior);
      const known=authoritative.get(p.id);
      if(snapshot&&(!known||snapshot.serverStartedAt>known.serverStartedAt)){
        authoritative.set(p.id,snapshot);
        if(p.id!==G.playerId||!latestRequest)motions.set(p.id,snapshot);
      }
      if(!motions.has(p.id)){
        const initial={room,to:positions[p.id],path:[positions[p.id]],duration:0,startedAt:0};
        motions.set(p.id,initial);authoritative.set(p.id,initial);
      }
      let button=actors.get(p.id);
      if(!button){
        button=document.createElement('button');button.type='button';
        button.className='interior-person'+(p.id===G.playerId?' is-self':'');
        button.dataset.playerId=p.id;
        const suit=document.createElement('span');suit.className='interior-suit';suit.setAttribute('aria-hidden','true');
        suit.innerHTML='<svg viewBox="0 0 40 50"><ellipse class="suit-shadow" cx="20" cy="46" rx="15" ry="3"/><path class="suit-pack" d="M29 20h5v17h-5Z"/><path class="suit-body" d="M8 22Q7 7 20 7t12 15v17l-4 4h-7v-8h-3v8h-8L7 39Z"/><rect class="suit-visor" x="12" y="14" width="18" height="12" rx="5"/><path class="suit-reflection" d="M16 17h9"/><path class="suit-seam" d="M11 30h17"/></svg>';
        const label=document.createElement('span');label.className='interior-name';
        const full=document.createElement('span');full.className='interior-fullname';full.setAttribute('aria-hidden','true');
        button.append(suit,label,full);button.onclick=()=>{clearPreview();if(p.id===G.playerId){cursor=at(p.id);hit.focus({preventScroll:true});}else selectPlayer(p.id);};
        actors.set(p.id,button);world.append(button);
      }
      const label=(p.name||'Crew')+(p.id===G.playerId?' (you)':'');
      const words=(p.name||'Crew').trim().split(/\s+/),number=(p.name||'').match(/\d+$/)?.[0];
      button.querySelector('.interior-name').textContent=p.id===G.playerId?'You':words[0]+(words.length>1&&number?' '+number:'');
      button.querySelector('.interior-fullname').textContent=label;button.dataset.fullName=label;
      button.setAttribute('aria-label',p.id===G.playerId?'Your position: '+(p.name||'Crew')+'. Focus room floor':'Walk beside '+(p.name||'crew member'));
      button.style.setProperty('--crew-color',playerColorById(p.id));
    });
    cursor??=at(G.playerId);draw();
  }

  function build() {
    actors.clear();objects.clear();view.replaceChildren();queuedAction=null;selectedPlayer=null;selectedBody=null;
    const heading=document.createElement('header');heading.className='interior-heading';
    const back=document.createElement('button');back.type='button';back.className='btn btn-ghost';
    back.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 5-7 7 7 7M2 12h19"/></svg><span>Station map</span>';back.onclick=()=>close();
    const title=document.createElement('div');title.className='interior-title';
    const h=document.createElement('h2');h.textContent=nameOf(room);
    title.append(h);
    const hint=document.createElement('span');hint.className='interior-hint';hint.setAttribute('role','status');hint.textContent='Click to walk';
    heading.append(back,title,hint);view.append(heading);
    floor=document.createElement('div');floor.className='interior-floor';
    world=document.createElement('div');world.className='interior-world';world.innerHTML=deck();
    hit=document.createElement('button');hit.type='button';hit.className='interior-walk-surface';
    hit.setAttribute('aria-label','Room floor. Click to walk, or choose a destination with arrow keys and press Enter.');
    hit.onpointermove=previewPointer;hit.onpointerleave=clearPreview;
    hit.onclick=e=>{
      const goal=e.detail?pick(floorPoint(e)):cursor||at(G.playerId);
      if(!goal){hoverMark.classList.add('was-rejected');setTimeout(()=>hoverMark?.classList.remove('was-rejected'),220);return;}
      walk(goal);
    };
    hit.onkeydown=e=>{
      const step={ArrowLeft:[-40,0],ArrowRight:[40,0],ArrowUp:[0,-40],ArrowDown:[0,40]}[e.key];
      if(step){e.preventDefault();const p=cursor||at(G.playerId);cursor=P.project(scene,{x:p.x+step[0],y:p.y+step[1]});cursorMark.style.left=cursor.x/12+'%';cursorMark.style.top=cursor.y/6+'%';cursorMark.hidden=false;}
      if(e.key==='Escape'&&ownsEscape()){e.preventDefault();e.stopPropagation();close();}
    };
    hit.onblur=()=>{cursorMark.hidden=true;};world.append(hit);
    const route=document.createElementNS(svgNS,'svg');route.classList.add('interior-route');route.setAttribute('viewBox','0 0 1200 600');route.setAttribute('aria-hidden','true');
    pathLine=document.createElementNS(svgNS,'path');previewLine=document.createElementNS(svgNS,'path');previewLine.classList.add('interior-preview-path');route.append(pathLine,previewLine);world.append(route);
    goalMark=document.createElement('span');goalMark.className='interior-goal';goalMark.setAttribute('aria-hidden','true');goalMark.hidden=true;
    cursorMark=document.createElement('span');cursorMark.className='interior-cursor';cursorMark.setAttribute('aria-hidden','true');cursorMark.hidden=true;
    hoverMark=document.createElement('span');hoverMark.className='interior-hover';hoverMark.setAttribute('aria-hidden','true');hoverMark.hidden=true;world.append(goalMark,cursorMark,hoverMark);
    floor.append(world);view.append(floor);
    context=document.createElement('div');context.className='interior-context';context.hidden=true;world.append(context);
  }

  function render() {
    if(!open)return;
    if(G.phase!=='gameplay'||!G.isAlive||!screen.classList.contains('active')){close(false);return;}
    const changed=room!==G.currentRoom||scene?.mapId!==G.map.id;
    if(changed){room=G.currentRoom;scene=P.layout(room,G.map.id);motions.clear();authoritative.clear();clearPending();cursor=null;build();}
    syncCrew();syncObjects();position();
  }
  function enter() {
    if(G.isMoving||!G.isAlive||G.phase!=='gameplay')return;
    const wasOpen=open,tile=map.querySelector('.current')?.getBoundingClientRect();
    screen.scrollLeft=0;screen.classList.add('room-exploring');open=true;view.hidden=false;
    if(!scene||room!==G.currentRoom||scene.mapId!==G.map.id){room='';render();}else render();
    map.style.visibility='hidden';position();
    if(!wasOpen&&!reduced()){
      const r=view.getBoundingClientRect(),dx=tile?(tile.left+tile.width/2-r.left-r.width/2)*.08:0;
      view.animate([{opacity:.35,transform:`translateX(${dx}px) scale(.96)`},{opacity:1,transform:'none'}],{duration:320,easing:'cubic-bezier(.16,1,.3,1)'});
    }
    hit?.focus({preventScroll:true});
  }
  function cancelQueuedAction() {
    if(!queuedAction)return;
    queuedAction=null;
    view.querySelector('.interior-hint').textContent='Click to walk';
  }
  window.RoomExplorer={open:enter,close,render,preview:(room,mapId,instance='mini')=>deck(P.layout(room,mapId),instance),positionOf,canAt,nearby,nearbyBodies,goToAction,cancelQueuedAction,select:selectPlayer,bodyPoint,targetFor:action=>nearby(action).find(p=>p.id===selectedPlayer)||nearby(action)[0],bodyTargetFor:action=>nearbyBodies(action).find(b=>b.bodyId===selectedBody)||nearbyBodies(action)[0]};
  window.addEventListener('game-actions-rendered',()=>{if(open){hit.disabled=!!G.isRepairing;if(G.isRepairing)clearPreview();syncObjects();renderContext();}});
  window.addEventListener('station-rendered',render);
  window.addEventListener('resize',position);
  new ResizeObserver(position).observe(map);
  new MutationObserver(()=>{
    if(G.phase!=='gameplay')suspended=false;
    if(!screen.classList.contains('active')||screen.inert){if(open)suspended=G.phase==='gameplay';close(false);}
    else if(suspended){suspended=false;enter();}
  }).observe(screen,{attributes:true,attributeFilter:['class','inert']});
  function clearRoomMotion(){motions.clear();authoritative.clear();clearPending();cursor=null;}
  socket.on('phase_changed',data=>{if(data.phase!=='gameplay'){G.isRepairing=false;hideFixProgress();close(false);clearRoomMotion();}});
  socket.on('disconnect',()=>{G.isRepairing=false;hideFixProgress();clearPending();if(authoritative.has(G.playerId))motions.set(G.playerId,authoritative.get(G.playerId));schedule();});
  socket.on('move_started',()=>{close(false);clearRoomMotion();});
  socket.on('vent_completed',clearRoomMotion);
  socket.on('room_moved',()=>{if(!G.isMoving&&G.phase==='gameplay'&&screen.classList.contains('active'))enter();});
  socket.on('move_completed',()=>{if(G.phase==='gameplay'&&screen.classList.contains('active'))enter();});
  socket.on('room_walk',data=>{
    if(!G.map||data.room!==G.currentRoom)return;
    const member=(G.roomPlayers[G.currentRoom]||[]).find(p=>p.id===data.playerId&&p.isAlive!==false);
    if(!member)return;
    const snapshot={...data,receivedAt:Date.now()};
    const motion=normalize(snapshot,P.layout(G.currentRoom,G.map.id),G.currentRoom);if(!motion)return;
    member.interior=snapshot;
    if(!scene||room!==G.currentRoom||!actors.has(data.playerId))return;
    if((authoritative.get(data.playerId)?.serverStartedAt||0)>motion.serverStartedAt)return;
    authoritative.set(data.playerId,motion);
    if(data.playerId===G.playerId){
      if(latestRequest&&data.requestId!==latestRequest)return;
      latestRequest='';clearTimeout(pendingTimer);
    }
    const previous=motions.get(data.playerId),shown=previous?P.sample(previous):motion.path[0];
    const remaining=Math.max(80,motion.duration-(Date.now()-motion.startedAt));
    const predictionAge=data.playerId===G.playerId?Date.now()-(previous?.startedAt||Date.now()):0;
    const visual={...motion,path:P.route(scene,shown,motion.to),startedAt:Date.now(),duration:remaining,leadIn:Math.max(0,(motion.leadIn||0)-predictionAge)};
    motions.set(data.playerId,visual);schedule();
  });
  socket.on('room_walk_rejected',data=>{
    if(data.requestId&&latestRequest&&data.requestId!==latestRequest)return;
    clearPending();if(authoritative.has(G.playerId))motions.set(G.playerId,authoritative.get(G.playerId));
    schedule();toast(data.message||'Cannot walk now','warning');
  });
})();
