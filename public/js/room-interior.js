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
  const ownsEscape=()=>!G.activeTaskId&&!G.pendingTaskId&&!screen.classList.contains('console-open')&&!document.querySelector('#minigame-modal:not(.hidden),.action-picker-overlay,#game-exit-dialog:not(.hidden),#mission-actions[open],#sabotage-panel:not(.hidden),#chat-panel[open],#evidence-overlay:not([hidden])');
  const closeWithEscape = event => {
    if(event.key==='Escape'&&!event.defaultPrevented&&ownsEscape()){event.preventDefault();event.stopPropagation();close();}
  };
  view.addEventListener('keydown', closeWithEscape);
  roomHeader.addEventListener('keydown', closeWithEscape);
  back.addEventListener('click', () => close());
  const motions = new Map(), authoritative = new Map(), actors = new Map();
  const objects=new Map();
  let selectedPlayer=null,selectedBody=null,context,queuedAction=null,actionSignature='';
  let open = false, suspended = false, room = '', scene, world, floor, hit, goalMark, cursorMark, hoverMark;
  let frame = 0, request = 0, latestRequest = '', pendingTimer, dispatchTimer, lastDispatch = 0, cursor;
  const nameOf = name => name === 'Communications' ? 'Comms' : name;
  const reduced = () => prefersReducedMotion();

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
    const projection = instance === 'full' ? 'none' : 'xMidYMid meet';
    return `<svg class="interior-deck" viewBox="${roomViewBox}" preserveAspectRatio="${projection}" aria-hidden="true" style="--deck-fill:url(#${material}-deck);--walk-fill:url(#${material}-floor);--fitting-fill:url(#${material}-fitting)">
      <defs><linearGradient id="${material}-deck" x2="0" y2="1"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface-sunken)"/></linearGradient>
      <linearGradient id="${material}-fitting" x2="0" y2="1"><stop stop-color="var(--surface2)"/><stop offset="1" stop-color="var(--surface-raised)"/></linearGradient>
      ${floor ? `<radialGradient id="${material}-floor" r=".72"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface)"/></radialGradient>` : ''}</defs>
      <path class="deck-hull" d="${outline}"/><path class="deck-ribs" d="${outline}"/>${floor}
      ${floor ? `<g class="deck-stencil" fill="none" stroke="var(--sector)" opacity=".32">
        <path stroke-width="3" d="M130 155v-28h80m780 0h80v28M130 445v28h80m780 0h80v-28"/>
        <path stroke-width="9" stroke-dasharray="12 7" d="M345 74H855M345 526H855"/>
        <circle cx="600" cy="300" r="94" stroke-dasharray="32 5" stroke-width="3"/>
        <path d="M480 300h240M600 180v240M65 272h90m890 0h90M65 328h90m890 0h90"/>
      </g>` : ''}
      <g class="deck-construction">${ribs}<path d="M300 42v20m300 -20v20m300 -20v20M300 538v20m300 -20v20m300 -20v20"/></g>
      <g class="deck-services"><path d="M155 66h150m590 0h150M155 534h150m590 0h150"/><path class="deck-drains" d="M156 530v8m9 -8v8m9 -8v8m9 -8v8m834 -8v8m9 -8v8m9-8v8m9-8v8"/></g>${floor && window.DeckArt ? DeckArt.draw(geometry,material,walkZone) : geometry.equipment.map(fitting).join('')}</svg>`;
  }

  function airlockArt(edge) {
    if (edge === 'left' || edge === 'right') {
      const mirror = edge === 'right' ? ' transform="translate(60 0) scale(-1 1)"' : '';
      return `<svg viewBox="0 0 60 120" aria-hidden="true">
        <g${mirror}>
          <path class="airlock-shadow" d="M5 13H31L43 24V104L31 118H5Z"/>
          <path class="airlock-threshold" d="M26 24L54 32V89L26 98Z"/>
          <path class="airlock-grooves" d="M42 29V93M48 31V91"/>
          <path class="airlock-frame" d="M5 8H30L40 18V101L30 112H5Z"/>
          <path class="airlock-jamb" d="M30 8L40 18V101L30 112Z"/>
          <path class="airlock-recess" d="M9 16L28 20V100L9 104Z"/>
          <svg class="airlock-track" x="10" y="20" width="18" height="80" viewBox="0 0 18 80">
            <g class="airlock-leaf leaf-start"><path d="M1 2H17V38H1Z"/><path class="airlock-grooves" d="M5 8v23m7-23v23"/></g>
            <g class="airlock-leaf leaf-end"><path d="M1 42H17V78H1Z"/><path class="airlock-grooves" d="M5 49v23m7-23v23"/></g>
          </svg>
          <path class="airlock-grooves" d="M8 11H28M8 109H28"/>
          <path class="airlock-light" d="M34 25v11m0 48v11"/>
          <path class="airlock-lock" d="M15 59v-3a4 4 0 0 1 8 0v3m-10 0h12v8H13Z"/>
        </g>
      </svg>`;
    }
    const top = edge === 'top';
    const opening = top ? 13 : 30;
    const frame = top ? 'M9 5H111L116 10V39L110 45H10L4 39V10Z' : 'M9 23H111L116 28V53L110 59H10L4 53V28Z';
    const threshold = top ? 'M18 42H102L112 56H8Z' : 'M8 10H112L102 25H18Z';
    const sill = top ? 'M10 39H110L114 43L108 48H12L6 43Z' : 'M10 53H110L114 57L108 62H12L6 57Z';
    const grooves = top ? 'M20 50h80m-73 4h66' : 'M20 16h80m-73 -4h66';
    return `<svg viewBox="0 0 120 64" aria-hidden="true">
      <path class="airlock-threshold" d="${threshold}"/>
      <path class="airlock-grooves" d="${grooves}"/>
      <path class="airlock-frame" d="${frame}"/>
      <rect class="airlock-recess" x="11" y="${opening}" width="98" height="25" rx="2"/>
      <svg class="airlock-track" x="12" y="${opening}" width="96" height="25" viewBox="0 0 96 25">
        <g class="airlock-leaf leaf-start"><path d="M0 2H46V23H0Z"/><path class="airlock-grooves" d="M7 7h29M7 18h29"/></g>
        <g class="airlock-leaf leaf-end"><path d="M50 2H96V23H50Z"/><path class="airlock-grooves" d="M60 7h29m-29 11h29"/></g>
      </svg>
      <path class="airlock-jamb" d="${sill}"/>
      <path class="airlock-light" d="M44 ${opening - 3}h32"/>
      <path class="airlock-lock" d="M56 ${opening + 12}v-4a4 4 0 0 1 8 0v4m-10 0h12v9H54Z"/>
    </svg>`;
  }

  function doorwayMount(point) {
    const edge = P.wallEdge(scene,point);
    const side = edge === 'left' || edge === 'right';
    const rim = scene.bounds[edge] + (edge === 'left' || edge === 'top' ? -10 : 10);
    const anchor = side ? {x: rim, y: point.y} : {x: point.x, y: rim};
    return {edge, anchor, captionOnLeft: !side && point.x < WORLD.width / 2};
  }

  function objectArt(record) {
    const wrap=(content,box='0 0 80 64')=>`<svg viewBox="${box}" aria-hidden="true">${content}</svg>`;
    if(record.action==='exit')return airlockArt(record.edge);
    if(record.body)return wrap('<ellipse class="body-contact" cx="40" cy="38" rx="33" ry="9"/><ellipse class="body-selection" cx="40" cy="38" rx="36" ry="13"/><path class="body-trace" d="M12 39q12 13 43 3m9 -4h8"/><g transform="rotate(-12 40 28)"><path class="suit-pack" d="M26 16h25v9H26Z"/><path class="suit-body" d="M29 24l-12 2l-9 -6l-4 6l11 9l17 -1l13 2l6 7l6 -4l-6 -13Z"/><path class="suit-body" d="M50 19q22 -6 24 8q2 14 -17 13l-10 -5Z"/><path class="suit-visor" d="M59 22q13 -2 13 6t-13 7q-5 -7 0 -13Z"/><path class="suit-reflection" d="M64 24l4 1"/><path class="suit-seam" d="M31 25l-3 8m15 -7l-2 8M12 24l-3 5"/><path class="body-arm" d="M38 28l-4 10l-10 1"/></g>','0 0 80 56');
    if(record.action==='vent')return wrap('<ellipse class="object-shadow" cx="40" cy="43" rx="35" ry="13"/><path class="vent-rim" d="M15 16h50q11 0 11 12v13q0 11 -11 11H15Q4 52 4 41V28q0 -12 11 -12Z"/><path class="vent-well" d="M17 22h46q6 0 6 7v11q0 6 -6 6H17q-6 0 -6 -6V29q0 -7 6 -7Z"/><path class="vent-slats" d="M20 23v22m10 -22v22m10 -22v22m10 -22v22m10 -22v22"/><path class="vent-handle" d="M33 17v-4h14v4"/><circle class="object-bolt" cx="10" cy="34" r="2"/><circle class="object-bolt" cx="70" cy="34" r="2"/>');
    if(record.action==='meeting')return wrap('<ellipse class="object-shadow" cx="40" cy="45" rx="24" ry="9"/><path class="alarm-mount" d="M19 15l10 -7h22l10 7v29l-10 9H29l-10 -9Z"/><circle class="alarm-ring" cx="40" cy="30" r="18"/><circle class="alarm-switch" cx="40" cy="30" r="11"/><path class="alarm-guard" d="M25 17l30 26M25 43l30 -26"/><path class="alarm-mark" d="M40 25v7m0 3v1"/>');
    if(record.action==='camera')return wrap('<ellipse class="object-shadow" cx="40" cy="50" rx="24" ry="6"/><path class="device-plinth" d="M25 45h30l6 9H19Z"/><path class="device-arm" d="M41 46V32l-12 -8"/><path class="device-shell" d="M15 13l38 -4l9 8l-5 16l-40 -3Z"/><path class="device-lens" d="M53 11l14 3l-5 20l-13 -3Z"/><circle class="device-light" cx="24" cy="21" r="2"/>');
    if(record.action==='inspect')return wrap('<ellipse class="object-shadow" cx="40" cy="49" rx="23" ry="7"/><path class="device-plinth" d="M24 44h29l8 10H17Z"/><path class="device-arm" d="M33 43l7 -11"/><circle class="device-shell" cx="45" cy="23" r="17"/><circle class="device-lens" cx="45" cy="23" r="11"/><path class="device-reticle" d="M45 15v5m0 6v5m-8 -8h5m6 0h5"/>');
    if(record.action==='fix')return wrap('<ellipse class="object-shadow" cx="40" cy="48" rx="29" ry="8"/><path class="repair-case" d="M12 30l10 -12h37l10 12l-5 20H16Z"/><path class="device-shell" d="M22 33h38v11H22Z"/><path class="repair-tool" d="M29 34l17 -16q-1 -9 9 -9l-5 6l4 5l7 -4q0 9 -9 9L36 41Z"/><path class="object-seam" d="M20 47h10m20 0h10"/>');
    return wrap('<ellipse class="object-shadow" cx="40" cy="51" rx="24" ry="6"/><path class="device-plinth" d="M23 45h34l6 10H17Z"/><path class="device-arm" d="M39 44V30"/><path class="device-shell" d="M16 10h48l5 23l-8 7H19l-8 -7Z"/><path class="device-display" d="M22 16h36l3 14H19Z"/><path class="device-trace" d="M26 25h6l4 -5l5 7l4 -4h9"/><path class="device-keys" d="M23 34h6m6 0h6m6 0h6"/>');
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
    const area = map.getBoundingClientRect();
    const frame = screen.getBoundingClientRect();
    const desktop = desktopLayout.matches;
    const bottom = desktop ? Math.min(frame.bottom, actionDock.getBoundingClientRect().top - 16) : area.bottom;
    Object.assign(view.style, {
      left: area.left - frame.left + 'px',
      top: area.top - frame.top + 'px',
      width: area.width + 'px',
      height: Math.max(0, bottom - area.top) + 'px',
    });
    if (!floor || !world) return;
    const {paddingLeft, paddingRight, paddingTop, paddingBottom, rowGap} = getComputedStyle(floor);
    const hintSpace = desktop ? walkHint.offsetHeight + parseFloat(rowGap) : 0;
    const availableWidth = Math.max(0, floor.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
    const availableHeight = Math.max(0, floor.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) - hintSpace);
    const roomAspect = WORLD.width / WORLD.height;
    const height = Math.min(availableHeight, availableWidth / roomAspect);
    const width = Math.min(availableWidth, height * (desktop ? 3.15 : roomAspect));
    world.style.width = width + 'px';
    world.style.height = height + 'px';
    world.style.setProperty('--room-scale', height / WORLD.height);
    draw();
  }

  function placeOnFloor(node, point) {
    node.style.left = point.x / WORLD.width * 100 + '%';
    node.style.top = point.y / WORLD.height * 100 + '%';
  }

  function clearPending() {clearTimeout(pendingTimer);clearTimeout(dispatchTimer);latestRequest='';}
  function close(focus=true) {
    cancelQueuedAction();
    if(hit)clearPreview();
    open=false;view.hidden=true;roomHeader.hidden=true;map.style.visibility='';cancelAnimationFrame(frame);frame=0;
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
  function standingPoint(geometry,point,action) {
    const gap = 56;
    const dy = point.y + gap <= geometry.bounds.bottom ? gap : -gap;
    for (const [dx, offsetY] of [[0,dy],[-gap,0],[gap,0]]) {
      const floor = P.project(geometry,{x:point.x+dx,y:point.y+offsetY});
      if (P.distance(floor,point) > P.RADIUS && P.inReach(geometry,floor,point,action)) return floor;
    }
    return point;
  }
  function goToAction(action,target,run) {
    if(!G.isAlive||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing)return;
    cancelQueuedAction();
    if(!socket.connected){toast('Reconnect before moving.','warning');return;}
    const geometry=P.layout(G.currentRoom,G.map.id);
    const point=action==='task'?P.taskPoint(geometry,target):P.actionPoint(geometry,action,target);
    if(canAt(action,point)){run();return;}
    if(!open)enter();
    queuedAction={room:G.currentRoom,point,action,run};
    walkHint.textContent='Walking to '+(action==='task'?'task station':action==='exit'?nameOf(target):action==='vent'?'vent':action+' console');
    walk(action==='exit'?P.exitLanding(geometry,target):standingPoint(geometry,point,action),null,true);
  }
  function selectPlayer(id) {
    cancelQueuedAction();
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
    if(!run){placeLabels();return;}
    let button=context.querySelector('button');
    if(!button){button=document.createElement('button');button.type='button';button.className='btn';context.append(button);}
    button.dataset.action=action;button.textContent=label;button.setAttribute('aria-label',label+' '+(person?.name||body?.playerName||'body'));button.onclick=run;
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
    if(!open)return;
    const records=[];
    for (const dest of G.map.adjacency?.[room] || []) {
      const point = P.actionPoint(scene, 'exit', dest);
      records.push({id: 'exit:' + dest, targetRoom: dest, point, ...doorwayMount(point),
        label: 'Exit to ' + nameOf(dest), caption: nameOf(dest), run: () => moveToRoom(dest), action: 'exit'});
    }
    G.tasks.filter(t=>t.room===room&&!t.isFake&&!G.completedTasks.includes(t.id)&&G.role==='human').forEach(t=>records.push({id:'task:'+t.id,point:P.taskPoint(scene,t),label:t.name,caption:'Work',icon:'tasks',run:()=>openTask(t),action:'task'}));
    records.push({id:'meeting',point:P.actionPoint(scene,'meeting'),label:'Meeting',icon:'bell',run:()=>{if(canAt('meeting',P.actionPoint(scene,'meeting')))callMeeting();else goToAction('meeting',null,()=>toast('At the emergency panel. Press Meeting to call.','info'));},action:'meeting'});
    if(G.role==='parasite'&&(G.map.vents||[]).some(v=>v.a===room||v.b===room))records.push({id:'vent',point:P.actionPoint(scene,'vent'),label:'Vent',icon:'vent',run:()=>document.getElementById('btn-vent')?.click(),action:'vent'});
    if(G.role==='human'&&room==='Security')records.push({id:'camera',point:P.actionPoint(scene,'camera'),label:'Cameras',icon:'camera',run:useCamera,action:'camera'});
    if(G.variant==='detective'&&!G.detectiveUsed)records.push({id:'inspect',point:P.actionPoint(scene,'inspect'),label:'Inspect',icon:'inspect',run:inspectRoom,action:'inspect'});
    if(G.activeSabotage&&G.role==='human'&&{lights:'Lab',reactor:'Reactor',doors:'Security',comms:'Communications'}[G.activeSabotage.type]===room)records.push({id:'fix',point:P.actionPoint(scene,'fix'),label:'Repair',icon:'fix',run:fixSabotage,action:'fix'});
    G.visibleBodies.filter(b=>b.room===room&&!b.reported).forEach(b=>{
      const point = bodyPoint(b);
      records.push({id:'body:'+b.bodyId,body:b,point,label:'Body: '+(b.playerName||b.victimName||b.bodyName||'Unknown crew'),caption:'Body',action:'report',run:()=>{
        cancelQueuedAction();
        selectedBody=b.bodyId;selectedPlayer=null;
        if(!canAt('report',point))walk(standingPoint(scene,point,'report'));
        renderContext();
      }});
    });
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
      button.dataset.edge=record.edge||'';
      button.classList.toggle('caption-on-left',!!record.captionOnLeft);
      if(locked)button.title='Door locked: '+nameOf(record.targetRoom);
      const art=objectArt(record);
      if(stored.art!==art){button.innerHTML=art;const label=document.createElement('span');label.className='object-caption';button.append(label);stored.art=art;}
      button.querySelector('.object-caption').textContent=record.caption||record.label;
      if(record.action==='task' || record.action==='vent') button.classList.add('has-floor-label');
      if(record.body){const id=record.body.playerId||G.players.find(p=>p.name===(record.body.playerName||record.body.victimName||record.body.bodyName))?.id;button.style.setProperty('--crew-color',id?playerColorById(id):'var(--text3)');}
      placeOnFloor(button,record.anchor||record.point);
      const nearbyObjects=record.anchor?0:records.slice(0,index).filter(r=>!r.body&&!record.body&&P.distance(r.point,record.point)<35).length;
      const inward=record.point.x>WORLD.width/2?-1:1;
      button.style.setProperty('--object-offset',nearbyObjects*48*inward+'px');
      button.onclick=record.run;
    });
  }
  function floorPoint(event) {
    const r=world.getBoundingClientRect();
    return {x:(event.clientX-r.left)*WORLD.width/r.width,y:(event.clientY-r.top)*WORLD.height/r.height};
  }
  function pick(point) {return P.destination(scene,point,Math.min(16,5*WORLD.width/world.clientWidth));}
  function trackPointer(event) {
    if(event.pointerType==='touch'||hit.disabled)return;
    const point=floorPoint(event),goal=pick(point);
    cursorMark.hidden=true;
    hoverMark.hidden=false;
    placeOnFloor(hoverMark,goal||point);
    hoverMark.classList.toggle('is-blocked',!goal);
    hit.classList.add('is-tracking');
  }
  function clearPreview() {hoverMark.hidden=true;hit.classList.remove('is-tracking');}

  function schedule() {if(open&&!frame)frame=requestAnimationFrame(draw);}
  function overlaps(a,b,gap=0) {
    return a.left<b.right+gap && a.right>b.left-gap && a.top<b.bottom+gap && a.bottom>b.top-gap;
  }

  function placeLabels(contextAnchor) {
    const w=world.clientWidth, h=world.clientHeight, worldBox=world.getBoundingClientRect();
    if (!w || !h || !worldBox.width || !worldBox.height) return;
    const sx=w/worldBox.width, sy=h/worldBox.height;
    const localBox = node => {
      const box = node.getBoundingClientRect();
      return {
        left:(box.left-worldBox.left)*sx, right:(box.right-worldBox.left)*sx,
        top:(box.top-worldBox.top)*sy, bottom:(box.bottom-worldBox.top)*sy,
      };
    };
    const crew = [...actors.values()].map(button=>({
      button, hitBox:localBox(button), suit:localBox(button.querySelector('.interior-suit')),
    }));
    crew.sort((a,b)=>Number(b.button.classList.contains('is-self'))-Number(a.button.classList.contains('is-self')));
    const props = [...objects.values()].map(object=>({
      object, hitBox:localBox(object.button), art:localBox(object.button.querySelector('svg')),
      caption:object.button.querySelector('.object-caption'),
    }));
    const reserved = props.flatMap(({art,hitBox})=>[art,hitBox]);
    for(const {x,y,w:width,h:height} of scene.equipment) {
      reserved.push({left:x*w/WORLD.width,right:(x+width)*w/WORLD.width,
        top:y*h/WORLD.height,bottom:(y+height)*h/WORLD.height});
    }
    for(const {object,caption} of props) {
      if(object.action==='exit')reserved.push(localBox(caption));
    }
    const updates = [];
    function reserve(label,anchor,parent) {
      const width=label.offsetWidth, height=label.offsetHeight, gap=5;
      const x=(anchor.left+anchor.right-width)/2, y=(anchor.top+anchor.bottom-height)/2;
      const left=anchor.left-width-gap, right=anchor.right+gap;
      const above=anchor.top-height-gap, below=anchor.bottom+gap;
      const outerLeft=left-16, outerRight=right+16;
      const candidates=[
        [x,below],[x,above],[left,y],[right,y],[left,below],[right,below],[left,above],[right,above],
        [outerLeft,y],[outerRight,y],[x,below+height+gap],[x,above-height-gap],
        [outerLeft,below],[outerRight,below],[outerLeft,above],[outerRight,above],
      ];
      let best, score=Infinity;
      for(const [cx,cy] of candidates) {
        const px=Math.max(2,Math.min(w-width-2,cx)), py=Math.max(2,Math.min(h-height-2,cy));
        const box={left:px,top:py,right:px+width,bottom:py+height};
        const suitConflicts=crew.filter(({suit})=>overlaps(box,suit,3)).length;
        const hitConflicts=crew.filter(({hitBox})=>hitBox!==parent && overlaps(box,hitBox,2)).length;
        const conflicts=reserved.filter(item=>item!==parent && overlaps(box,item,2)).length;
        const penalty=suitConflicts*(reserved.length+crew.length+1)+hitConflicts+conflicts;
        if(penalty<score){best=box;score=penalty;}
        if(!penalty)break;
      }
      reserved.push(best);
      updates.push({label,x:best.left-parent.left,y:best.top-parent.top});
    }
    if(contextAnchor)reserve(context,localBox(contextAnchor),{left:0,top:0});
    for(const {object,art,hitBox,caption} of props) {
      if(object.action==='exit')continue;
      reserve(caption,art,hitBox);
    }
    for(const {button,hitBox,suit} of crew) reserve(button.querySelector('.interior-name'),suit,hitBox);
    for(const {object,art} of props) {
      if(object.action!=='exit')object.button.classList.toggle('is-occupied',crew.some(({suit})=>overlaps(suit,art)));
    }
    for(const {label,x,y} of updates) {
      label.style.left=x+'px';label.style.top=y+'px';
    }
  }
  function draw() {
    cancelAnimationFrame(frame);frame=0;
    if(!open||!world)return;
    const now=Date.now();let moving=false;
    const scaleX = world.clientWidth / WORLD.width, scaleY = world.clientHeight / WORLD.height;
    actors.forEach((button,id)=>{
      const m=motions.get(id);if(!m)return;
      const walking=now<m.startedAt+m.duration;
      const point=P.sample(m,now);
      if (walking) {
        const dx = point.x - P.sample(m, now - 35).x;
        if (Math.abs(dx) > .1) button.classList.toggle('faces-left', dx < 0);
      }
      placeOnFloor(button,point);
      button.classList.toggle('near-top',point.y*scaleY<62);
      button.classList.toggle('near-left',point.x*scaleX<100);
      button.classList.toggle('near-right',(WORLD.width-point.x)*scaleX<100);
      button.classList.toggle('is-walking',walking&&!reduced());
      if(walking)moving=true;
      if(id===G.playerId){
        goalMark.hidden=!walking;placeOnFloor(goalMark,m.to);
      }
    });
    objects.forEach(o=>o.button.classList.toggle('is-near',canAt(o.action,o.point)));
    renderContext();
    const signature=[nearby('kill')[0]?.id,nearby('protect')[0]?.id,nearbyBodies('report')[0]?.bodyId,nearbyBodies('clean')[0]?.bodyId,canAt('fix',P.actionPoint(scene,'fix')),canAt('camera',P.actionPoint(scene,'camera')),G.isRepairing].join(':');
    if(signature!==actionSignature){actionSignature=signature;renderActionBar();}
    if(queuedAction&&queuedAction.room===room&&!latestRequest&&canAt(queuedAction.action,queuedAction.point)){
      const queued=queuedAction;cancelQueuedAction();queued.run();
    }
    if(moving)schedule();
  }

  function walk(point,targetPlayerId,keepAction=false) {
    if(!keepAction)cancelQueuedAction();
    if(!open||!G.isAlive||G.isMoving||G.activeTaskId||G.pendingTaskId||G.isRepairing||!socket.connected){cancelQueuedAction();return;}
    clearTimeout(dispatchTimer);
    const delay=Math.max(0,90-(Date.now()-lastDispatch));
    if(delay){dispatchTimer=setTimeout(()=>walk(point,targetPlayerId,keepAction),delay);return;}
    const gap=Math.max(40,Math.min(60,28*WORLD.height/world.clientHeight));
    let goal, prediction;
    try {
      goal=targetPlayerId?P.approach(scene,at(G.playerId),at(targetPlayerId),gap):P.destination(scene,point);
      if(!goal){cancelQueuedAction();return;}
      if(!keepAction&&P.distance(at(G.playerId),goal)<3)return;
      const previous=motions.get(G.playerId),continuing=previous&&Date.now()<previous.startedAt+previous.duration;
      prediction={room,...P.plan(scene,at(G.playerId),goal,Date.now(),continuing)};
    } catch {cancelQueuedAction();toast('There is no free space at that destination.','warning');return;}
    lastDispatch=Date.now();latestRequest=G.playerId+':'+(++request);
    motions.set(G.playerId,prediction);cursor=goal;schedule();
    clearTimeout(pendingTimer);
    pendingTimer=setTimeout(()=>{
      restoreRoomPosition();
      toast('Movement could not be confirmed. Try again.','warning');
    },4000);
    socket.emit('walk_in_room',{roomId:G.roomId,playerId:G.playerId,room,point:goal,targetPlayerId,gap,requestId:latestRequest});
  }

  function restoreRoomPosition() {
    clearPending();
    cancelQueuedAction();
    const confirmed=authoritative.get(G.playerId);
    if(confirmed){
      motions.set(G.playerId,confirmed);
      cursor=P.sample(confirmed);
      if(cursorMark&&!cursorMark.hidden)placeOnFloor(cursorMark,cursor);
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
        suit.innerHTML = flightSuit('inherit', p.id);
        const label=document.createElement('span');label.className='interior-name';
        const full=document.createElement('span');full.className='interior-fullname';full.setAttribute('aria-hidden','true');
        const target=document.createElement('span');target.className='interior-person-hit';target.setAttribute('aria-hidden','true');
        button.append(target,suit,label,full);button.onclick=()=>{clearPreview();if(p.id===G.playerId){cursor=at(p.id);hit.focus({preventScroll:true});}else selectPlayer(p.id);};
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
    roomTitle.textContent = nameOf(room);
    walkHint.textContent = 'Click to walk';
    floor=document.createElement('div');floor.className='interior-floor';floor.dataset.sector=room;
    world=document.createElement('div');world.className='interior-world';world.innerHTML=deck();
    hit=document.createElement('button');hit.type='button';hit.className='interior-walk-surface';
    hit.setAttribute('aria-label','Room floor. Click to walk, or choose a destination with arrow keys and press Enter.');
    hit.onpointerenter=hit.onpointermove=trackPointer;
    hit.onpointerleave=hit.onpointercancel=clearPreview;
    hit.onclick=e=>{
      const goal=e.detail?pick(floorPoint(e)):cursor||at(G.playerId);
      if(goal)walk(goal);
    };
    hit.onkeydown=e=>{
      const step={ArrowLeft:[-40,0],ArrowRight:[40,0],ArrowUp:[0,-40],ArrowDown:[0,40]}[e.key];
      if(step){e.preventDefault();clearPreview();const p=cursor||at(G.playerId);cursor=P.project(scene,{x:p.x+step[0],y:p.y+step[1]});placeOnFloor(cursorMark,cursor);cursorMark.hidden=false;}
    };
    hit.onblur=()=>{cursorMark.hidden=true;};world.append(hit);
    goalMark=document.createElement('span');goalMark.className='interior-goal';goalMark.setAttribute('aria-hidden','true');goalMark.hidden=true;
    cursorMark=document.createElement('span');cursorMark.className='interior-cursor';cursorMark.setAttribute('aria-hidden','true');cursorMark.hidden=true;
    hoverMark=document.createElement('span');hoverMark.className='interior-hover';hoverMark.setAttribute('aria-hidden','true');hoverMark.hidden=true;
    hoverMark.innerHTML=`<svg viewBox="0 0 26 26">
      <g class="floor-reticle">
        <circle class="reticle-base" cx="13" cy="13" r="8.5"/>
        <path d="M9 5H7a2 2 0 0 0-2 2v2m12-4h2a2 2 0 0 1 2 2v2M5 17v2a2 2 0 0 0 2 2h2m12-4v2a2 2 0 0 1-2 2h-2"/>
        <circle class="reticle-center" cx="13" cy="13" r="1.65"/>
      </g>
      <g class="barrier-reticle">
        <path class="reticle-base" d="M9 5h8l4 4v8l-4 4H9l-4-4V9Z"/>
        <path d="M9 13h8"/>
      </g>
    </svg>`;
    world.append(goalMark,cursorMark,hoverMark);
    floor.append(world);view.append(floor);placeRoomHeader();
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
    screen.scrollLeft=0;screen.classList.add('room-exploring');open=true;view.hidden=false;roomHeader.hidden=false;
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
    clearTimeout(dispatchTimer);
    walkHint.textContent='Click to walk';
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

  window.RoomExplorer={open:enter,close,reset,render,preview,positionOf,canAt,nearby,nearbyBodies,goToAction,cancelQueuedAction,select:selectPlayer,bodyPoint,targetFor:action=>nearby(action).find(p=>p.id===selectedPlayer)||nearby(action)[0],bodyTargetFor:action=>nearbyBodies(action).find(b=>b.bodyId===selectedBody)||nearbyBodies(action)[0]};
  window.addEventListener('game-actions-rendered',()=>{if(open){hit.disabled=!!G.isRepairing;if(G.isRepairing)clearPreview();syncObjects();renderContext();}});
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
  function clearRoomMotion(){motions.clear();authoritative.clear();clearPending();cursor=null;}
  socket.on('phase_changed', data => { if (data.phase !== 'gameplay') reset(); });
  socket.on('disconnect',()=>{G.isRepairing=false;hideFixProgress();restoreRoomPosition();});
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
    if(!latestRequest||data.requestId!==latestRequest)return;
    restoreRoomPosition();
    toast(data.message||'Cannot walk now','warning');
  });
})();
