// Station overview map geometry, route previews, and animated transit rendering.
const ROOM_ICONS={ Lab:icon('lab',20), Reactor:icon('reactor',20), Security:icon('security',20), Storage:icon('storage',20), MedBay:icon('medbay',20), Communications:icon('comms',20) };
const { rooms: ALL_ROOMS, layouts: MAP_LAYOUTS, shells: MAP_SHELLS, ringLink, isBridgeLink, membraneCurve, ringBend, travelPath: stationTravelPath } = window.StationMapGeometry;
const SECTOR_FLAVOR={ Lab:'humming consoles', Reactor:'core heat rising', Security:'eyes everywhere', Storage:'crates & shadows', MedBay:'sterile, cold', Communications:'static on all bands' };
const COMPACT_MAP_LAYOUTS = {
  station_core: {
    ...MAP_LAYOUTS.station_core,
    Security: { x: 50, y: 26 },
    Reactor: { x: 50, y: 79 },
    Lab: { x: 20, y: 39 },
    Communications: { x: 80, y: 39 },
    MedBay: { x: 20, y: 66 },
    Storage: { x: 80, y: 66 },
    hub: { x: 50, y: 52.5 },
  },
  outpost_ring: {
    ...MAP_LAYOUTS.outpost_ring,
    Reactor: { x: 50, y: 26 },
    MedBay: { x: 50, y: 79 },
    Security: { x: 17, y: 40 },
    Lab: { x: 83, y: 40 },
    Storage: { x: 17, y: 65 },
    Communications: { x: 83, y: 65 },
  },
};
const LANDSCAPE_MAP_LAYOUTS = {
  station_core: {
    ...MAP_LAYOUTS.station_core,
    Security: { x: 50, y: 26 },
    Reactor: { x: 50, y: 78 },
    Lab: { x: 20, y: 35 },
    Communications: { x: 80, y: 35 },
    MedBay: { x: 20, y: 69 },
    Storage: { x: 80, y: 69 },
    hub: { x: 50, y: 52 },
  },
  outpost_ring: {
    ...MAP_LAYOUTS.outpost_ring,
    Reactor: { x: 50, y: 26 },
    MedBay: { x: 50, y: 78 },
    Security: { x: 19, y: 35 },
    Lab: { x: 81, y: 35 },
    Storage: { x: 19, y: 69 },
    Communications: { x: 81, y: 69 },
  },
};
const compactMapQuery = window.matchMedia('(max-width: 560px)');
const landscapeMapQuery = window.matchMedia('(max-height: 500px) and (min-width: 561px)');
const refreshMapAtBreakpoint = () => {
  if (document.getElementById('screen-game')?.classList.contains('active')) renderStationMap();
};
if (compactMapQuery.addEventListener) {
  compactMapQuery.addEventListener('change', refreshMapAtBreakpoint);
  landscapeMapQuery.addEventListener('change', refreshMapAtBreakpoint);
} else {
  compactMapQuery.addListener(refreshMapAtBreakpoint);
  landscapeMapQuery.addListener(refreshMapAtBreakpoint);
}
window.matchMedia('(min-width:769px)').addEventListener('change',refreshMapAtBreakpoint);
function membraneTube(from, to, { active = false, reachable = false, sealed = false, bend = 0, bridge = false, bridgeDown = false } = {}) {
  const path = `M ${from.x} ${from.y} ${membraneCurve(from, to, bend)}`;
  const state = (sealed ? ' is-sealed' : active ? ' active' : reachable ? ' reachable' : '')
    + (bridge ? ' is-bridge' : '')
    + (bridge && bridgeDown ? ' is-bridge-down' : '');
  return `<path class="map-tube-foot" d="${path}"/><path class="map-tube-joints" d="${path}" pathLength="100"/><path class="map-tube-shell" d="${path}"/><path class="map-corridor${state}" d="${path}"/><path class="map-corridor-seam" d="${path}"/>`;
}


function previewStationDestination(map,layout,button) {
  const target=button?.dataset.room,valid=button&&!button.disabled&&!G.isMoving;
  const path=map.querySelector('.map-route-preview');
  if (map.querySelector('.route-target') === (valid ? button : null) && (valid || !path?.getAttribute('d'))) return;
  map.querySelectorAll('.route-target').forEach(n=>n.classList.remove('route-target'));
  map.querySelectorAll('.room-cell .rc-state').forEach(n => { n.textContent = n.dataset.idle || ''; });
  if (path) {
    const route = valid && target !== G.currentRoom ? stationTravelPath(layout,G.currentRoom,target) : '';
    path.setAttribute('d', route);
    if (route) window.GameMotion?.play(path, [{opacity:.55},{opacity:1}], {duration:140}, 'route');
  }
  if(valid){button.classList.add('route-target');const state=button.querySelector('.rc-state');if(state)state.textContent=target===G.currentRoom?'Enter':(RoomPaths.passage(G.map.id,G.currentRoom,target,G.activeSabotage?.type).duration/1000)+'s';}
}

const ROOM_FLOORPLANS = {
  Lab: '<rect x="14" y="13" width="24" height="9" rx="2"/><rect x="14" y="35" width="24" height="9" rx="2"/><path d="M48 15h24v30H48M48 30h24"/><circle cx="57" cy="23" r="3"/><circle cx="64" cy="37" r="3"/>',
  Reactor: '<circle cx="44" cy="30" r="17"/><circle cx="44" cy="30" r="10"/><circle cx="44" cy="30" r="3"/><path d="M44 8v5m0 34v5M22 30h5m34 0h8M28 14l5 5m22 22 5 5M28 46l5-5m22-22 5-5"/>',
  Security: '<rect x="14" y="14" width="18" height="12" rx="2"/><rect x="37" y="14" width="18" height="12" rx="2"/><rect x="60" y="14" width="14" height="12" rx="2"/><path d="M15 32h59v11H15zM25 37h11m7 0h7m7 0h9"/>',
  Storage: '<rect x="14" y="13" width="20" height="15" rx="2"/><rect x="14" y="32" width="20" height="15" rx="2"/><rect x="40" y="13" width="20" height="15" rx="2"/><rect x="40" y="32" width="20" height="15" rx="2"/><path d="M68 15v30M73 15v30M18 20h12m14 0h12M18 39h12m14 0h12"/>',
  MedBay: '<rect x="14" y="14" width="26" height="32" rx="4"/><rect x="51" y="14" width="26" height="32" rx="4"/><path d="M14 24h26M51 24h26M25 30v10m-5-5h10M62 30v10m-5-5h10"/>',
  Communications: '<path d="M15 42h58M23 42V30h19v12M55 42V22h12v20M24 18a18 18 0 0 1 29 0M30 23a10 10 0 0 1 17 0"/><circle cx="39" cy="29" r="2"/><path d="M61 13v9m-5-9h10"/>',
};
function roomFloorplan(room) {
  return `<svg class="rc-plan" viewBox="0 0 96 60" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true" focusable="false"><path class="rc-plan-shell" d="M10 6h64l12 12v28l-8 8H10l-6-6V12Z"/>${ROOM_FLOORPLANS[room] || ''}</svg>`;
}

function overviewBulkhead(ring) {
  const shell = ring
    ? 'M22 2H226Q246 2 246 22V114Q246 134 226 134H22Q2 134 2 114V22Q2 2 22 2Z'
    : 'M17 2H231L246 17V119L231 134H17L2 119V17Z';
  const seam = ring
    ? 'M22 7H226Q241 7 241 22V114Q241 129 226 129H22Q7 129 7 114V22Q7 7 22 7Z'
    : 'M19 7H229L241 19V117L229 129H19L7 117V19Z';
  return `<svg class="rc-bulkhead" viewBox="0 0 248 136" preserveAspectRatio="none" aria-hidden="true"><path class="rc-casing" d="${shell}"/><path class="rc-casing-rim" d="${seam}"/><path class="rc-casing-divider" d="M15 34H233M15 103H233"/></svg>`;
}

function animateLocalMovement(map, route) {
  if (movementFrame !== null) cancelAnimationFrame(movementFrame);
  movementFrame = null;
  const path = map.querySelector('.movement-trail');
  const bead = map.querySelector('.movement-bead');
  const flow = map.querySelector('.movement-flow');
  if (!path || !bead || !flow || !route || prefersReducedMotion()) return;
  const length = path.getTotalLength();
  const svg = path.ownerSVGElement.getBoundingClientRect();
  const sourceCell=map.querySelector(`[data-room="${route.from}"]`),destinationCell=map.querySelector(`[data-room="${route.to}"]`);
  const source = (sourceCell?.querySelector('.rc-preview')||sourceCell)?.getBoundingClientRect();
  const destination = (destinationCell?.querySelector('.rc-preview')||destinationCell)?.getBoundingClientRect();
  const inside = (point, box) => box && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
  let start = 0, end = null, screenLength = 0, previousPixel = null;
  const samples = [];
  for (let i = 0; i <= 240; i++) {
    const distance = length * i / 240, point = path.getPointAtLength(distance);
    const pixel = {x: svg.left + point.x * svg.width / 100, y: svg.top + point.y * svg.height / 100};
    if (previousPixel) screenLength += Math.hypot(pixel.x - previousPixel.x, pixel.y - previousPixel.y);
    samples.push({distance, screenLength}); previousPixel = pixel;
    if (inside(pixel, source)) start = distance;
    if (end === null && distance > start && inside(pixel, destination)) end = distance;
  }
  end ??= length;
  const screenDistance = distance => {
    const index = Math.min(239, Math.floor(distance / length * 240));
    const a = samples[index], b = samples[index + 1];
    return a.screenLength + (b.screenLength - a.screenLength) * (distance - a.distance) / (b.distance - a.distance || 1);
  };
  const startPixel = screenDistance(start), endPixel = screenDistance(end);
  const packetLength = Math.min(54, (endPixel - startPixel) * .28);
  flow.setAttribute('stroke-dasharray', `${packetLength} ${screenLength + packetLength}`);
  const update = () => {
    if (!G.isMoving || G.movementRoute !== route || !bead.isConnected || prefersReducedMotion()) { movementFrame = null; return; }
    const fraction = Math.min(1, Math.max(0, (Date.now() - route.startedAt) / (route.duration || 2000)));
    const pixelDistance = startPixel + (endPixel - startPixel + packetLength) * fraction;
    const index = Math.max(1, samples.findIndex(sample => sample.screenLength >= pixelDistance));
    const a = samples[index - 1], b = samples[index];
    const distance = pixelDistance >= screenLength ? length
      : a.distance + (b.distance - a.distance) * (pixelDistance - a.screenLength) / (b.screenLength - a.screenLength || 1);
    const point = path.getPointAtLength(distance);
    flow.setAttribute('stroke-dashoffset', packetLength - pixelDistance);
    bead.setAttribute('cx', point.x);
    bead.setAttribute('cy', point.y);
    movementFrame = fraction < 1 ? requestAnimationFrame(update) : null;
  };
  update();
}

function renderStationMap() {
  const map=document.getElementById('station-map');
  if (!map) return;
  const focusedRoom=map.contains(document.activeElement)?document.activeElement.closest('.room-cell')?.dataset.room:null;
  const hoveredRoom=map.querySelector('.room-cell:hover')?.dataset.room;
  const title=document.getElementById('station-map-title');
  if (title) title.textContent = G.map?.name || 'Station Map';
  const privacyNote = document.querySelector('#map-key .map-privacy-note');
  if (privacyNote) privacyNote.hidden = !G.isAlive;
  map.setAttribute('aria-label', `${G.map?.name || 'Station'} rooms${G.isMoving && G.movementRoute ? `, moving from ${G.movementRoute.from} to ${G.movementRoute.to}` : ''}`);
  map.setAttribute('aria-busy', String(!!G.isMoving));
  const layouts = compactMapQuery.matches ? COMPACT_MAP_LAYOUTS : landscapeMapQuery.matches ? LANDSCAPE_MAP_LAYOUTS : MAP_LAYOUTS;
  const layout = layouts[G.map?.id] || layouts.station_core;
  const ring = layout.links === 'ring';
  const pos = {};
  ALL_ROOMS.forEach(r => { pos[r] = layout[r] || { x: 50, y: 50 }; });

  const cellState = room => {
    const isCurrent=room===G.currentRoom;
    const bridgeDown = window.StationRules?.isSystemAffected?.(G.activeSabotage?.type, activeStationEventId(), 'outpost_bridge') ?? (G.activeSabotage?.type === 'lights');
    const isLocked=!!G.doors[room]||RoomPaths.passage(G.map?.id,G.currentRoom,room,G.activeSabotage?.type,bridgeDown).blocked;
    const myTask = G.role === 'human' && G.isAlive &&
      G.tasks.some(t => t.room === room && !t.isFake && !G.completedTasks.includes(t.id));
    const bodies=G.visibleBodies.filter(b=>b.room===room);
    const adj=G.map?.adjacency;
    const reachable=isCurrent||(adj&&adj[G.currentRoom]?.includes(room));
    let cls='room-cell';
    if (isCurrent)     cls+=' current';
    if (isLocked)      cls+=' locked';
    if (myTask)        cls+=' has-task';
    if (bodies.length) cls+=' has-body';
    if (reachable && !isCurrent && !isLocked && !G.doors[G.currentRoom] && G.isAlive) cls+=' is-reachable';
    if (!reachable&&!isLocked) cls+=' unreachable';
    return { isCurrent, isLocked, myTask, bodies, reachable, cls };
  };

  const {hull, seam, well, plating, ribs} = MAP_SHELLS[G.map?.id] || MAP_SHELLS.station_core;
  const corridors = [`<defs><linearGradient id="station-hull-material" x2="0" y2="1"><stop stop-color="var(--surface)"/><stop offset="1" stop-color="var(--bg)"/></linearGradient><linearGradient id="chamber-material" x2="0" y2="1"><stop stop-color="var(--surface-raised)"/><stop offset="1" stop-color="var(--surface-sunken)"/></linearGradient></defs>
    ${window.DeckArt?.hull(ring)||''}
    <path class="station-rim" d="${hull}"/><path class="station-hull" d="${hull}"/><path class="station-seam" d="${seam}"/>
    ${well ? `<path class="station-well" d="${well}"/>` : ''}<path class="station-plating" d="${plating}"/><path class="station-braces" d="${ribs}"/>`];
  const adj=G.map?.adjacency;
  (G.isAlive && G.role === 'parasite' ? G.map?.vents || [] : []).forEach(({a,b})=>{
    const pa=pos[a], pb=pos[b];
    corridors.push(`<path class="map-vent" d="M ${pa.x} ${pa.y} ${membraneCurve(pa, pb, -6)}"/>`);
  });
  if (layout.hub) ALL_ROOMS.forEach(room => {
    const connected = room === G.currentRoom || (adj ? adj[G.currentRoom]?.includes(room) : true);
    corridors.push(membraneTube(pos[room], layout.hub, {
      active: G.isAlive && room === G.currentRoom,
      reachable: G.isAlive && connected,
      sealed: connected && !!(G.doors[room] || G.doors[G.currentRoom]),
      bend: 0,
    }));
  });
  if (ring) for (let i=0;i<ALL_ROOMS.length;i++){
    for (let j=i+1;j<ALL_ROOMS.length;j++){
      const a=ALL_ROOMS[i], b=ALL_ROOMS[j];
      const linked = adj ? adj[a]?.includes(b) || adj[b]?.includes(a) : true;
      if (!ringLink(a, b) || !linked) continue;
      const bridge = isBridgeLink ? isBridgeLink(a, b) : false;
      const reachable = G.isAlive && (a === G.currentRoom || b === G.currentRoom);
      const bridgeDown = window.StationRules?.isSystemAffected?.(G.activeSabotage?.type, activeStationEventId(), 'outpost_bridge') ?? (G.activeSabotage?.type === 'lights');
      corridors.push(membraneTube(pos[a], pos[b], {
        active: reachable,
        sealed: !!(G.doors[a] || G.doors[b] || RoomPaths.passage(G.map?.id,a,b,G.activeSabotage?.type,bridgeDown).blocked),
        bend: bridge ? 0 : (ringBend ? ringBend(pos[a], pos[b]) : 0),
        bridge,
        bridgeDown: bridge && bridgeDown,
      }));
    }
  }
  const route = G.movementRoute;
  if (G.isMoving && route && pos[route.from] && pos[route.to] && !prefersReducedMotion()) {
    const path = stationTravelPath(layout,route.from,route.to);
    const beadAspect = map.clientWidth / Math.max(1, map.clientHeight);
    corridors.push(`<path class="movement-trail" d="${path}"/><path class="movement-flow" d="${path}"/><ellipse class="movement-bead" rx=".28" ry="${(.28 * beadAspect).toFixed(3)}"/>`);
  }

  const spatialOverview=window.matchMedia('(min-width:769px)').matches;
  const bulkhead = spatialOverview ? overviewBulkhead(ring) : '';
  const cellHtml = ALL_ROOMS.map(room=>{
    const st = cellState(room);
    const unreachable = !st.reachable && !st.isLocked;
    const sealedExit = !st.isCurrent && !!G.doors[G.currentRoom];
    const occupancyKnown = !G.isAlive || room === G.currentRoom;
    const here = occupancyKnown ? (G.roomPlayers[room] || []).filter(p => p.isAlive !== false) : [];
    const shownCrew = here.slice(0, 4);
    const crewChips = !here.length ? '' : spatialOverview
      ? `<span class="rc-occupancy" title="${esc(here.map(p => p.id === G.playerId ? 'You' : p.name).join(', '))}"><svg class="ui-icon" width="14" height="14" viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M3 3h4v4H3ZM1 9h8v5H7v-3H3v3H1ZM10 4h3v3h-3ZM11 9h4v4h-2v-2h-2Z"/></svg>${here.length}</span>`
      : shownCrew.map(p => '<i role="img" aria-label="' + esc(p.name) + '" style="--player-color:' + playerColorById(p.id) + '"' + (p.id === G.playerId ? ' class="you-ring"' : '') + ' title="' + esc(p.name) + '">' + esc(p.name).charAt(0).toUpperCase() + '</i>').join('') +
        (here.length > shownCrew.length ? '<i class="more" aria-label="' + (here.length - shownCrew.length) + ' more crew">+' + (here.length - shownCrew.length) + '</i>' : '');
    const meta = [];
    if (st.myTask) meta.push(`<span class="rc-marker rc-marker-task" title="Unfinished task">${spatialOverview ? icon('tasks', 13) : 'Task'}</span>`);
    const ventHere = G.isAlive && G.role === 'parasite' && (G.map?.vents || []).some(v => v.a === room || v.b === room);
    if (ventHere) meta.push(`<span class="rc-marker rc-marker-vent" title="Vent access">${spatialOverview ? icon('vent', 13) : 'Vent'}</span>`);
    const repairRoom = { lights:'Lab', reactor:'Reactor', doors:'Security', comms:'Communications' }[G.activeSabotage?.type];
    const repairHere = room === repairRoom;
    const arriving = G.arrival?.room === room && Date.now() - G.arrival.startedAt < 650;
    const constricting = repairHere && Date.now() < (G.sabotageMotionUntil || 0);
    if (repairHere) meta.push(`<span class="rc-marker rc-marker-repair" title="Repair location">${spatialOverview ? icon('wrench', 13) : 'Fix'}</span>`);
    if (st.bodies.length) {
      const expiresAt = Number(st.bodies[0].evidenceExpiresAt) || 0;
      const remaining = expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) : null;
      meta.push(`<span class="rc-marker rc-marker-body">Body${remaining !== null ? ` <time data-evidence-expires="${expiresAt}">${remaining}s</time>` : ''}</span>`);
    }
    const ariaParts = [room];
    if (st.isCurrent) ariaParts.push('your current room, activate to enter'+(st.isLocked?', door locked':''));
    else if (unreachable) ariaParts.push('out of reach');
    else if (st.isLocked || sealedExit) ariaParts.push('locked');
    else if (G.isAlive) ariaParts.push('reachable, activate to move');
    else ariaParts.push('observation only');
    ariaParts.push(occupancyKnown ? `${here.length} crew visible` : 'crew not visible');
    if (st.myTask) ariaParts.push('task available');
    if (st.bodies.length) ariaParts.push('body evidence');
    if (ventHere) ariaParts.push('vent access');
    if (repairHere) ariaParts.push('repair location');
    const action=st.isCurrent?'Enter room':unreachable?'Not connected':st.isLocked||sealedExit?'Locked':'Travel';
    const preview=spatialOverview&&window.RoomExplorer?.preview(room,G.map?.id);
    const idle = st.isCurrent ? 'Here' : st.isLocked ? 'Locked' : '';
    return `<button type="button" data-room="${room}" title="${esc(action+' · '+room)}" class="${st.cls}${repairHere ? ' repair-location' : ''}${arriving ? ' is-arriving' : ''}${constricting ? ' is-constricting' : ''}" ${unreachable || (!st.isCurrent&&(st.isLocked||G.doors[G.currentRoom])) || !G.isAlive || G.isMoving ? 'disabled' : ''}
      aria-label="${esc(ariaParts.join(', '))}"${st.isCurrent ? ' aria-current="location"' : ''}
      style="left:${pos[room].x}%;top:${pos[room].y}%;animation-delay:${arriving ? -Math.min(650, Date.now() - G.arrival.startedAt) : 0}ms"
      onclick="${st.isCurrent ? 'window.RoomExplorer?.open()' : `moveToRoom('${room}')`}">
      ${bulkhead}<span class="rc-top"><span class="rc-glyph" aria-hidden="true">${st.isLocked?icon('lock',18):ROOM_ICONS[room]}</span><span class="rc-name">${room==='Communications'?'Comms':room}</span>${spatialOverview?`<span class="rc-state${st.isLocked&&!st.isCurrent?' is-locked':''}" data-idle="${idle}">${idle}</span>`:''}</span>
      <span class="rc-interior">${preview?`<span class="rc-preview">${preview}</span>`:roomFloorplan(room)}${!spatialOverview?`<span class="rc-detail">${st.isCurrent?'<span class="rc-state">Here</span>':st.isLocked?'<span class="rc-state is-locked">Locked</span>':''}${crewChips?`<span class="rc-crew">${crewChips}</span>`:''}</span>`:''}</span>
      ${spatialOverview?`<span class="rc-footer"><span class="rc-meta">${meta.join('')}</span>${crewChips?`<span class="rc-crew">${crewChips}</span>`:''}</span>`:meta.length?`<span class="rc-meta">${meta.join('')}</span>`:''}
    </button>`;
  }).join('');

  map.classList.toggle('map-ring', ring);
  const hub = layout.hub ? `<div class="map-transit-hub" style="left:${layout.hub.x}%;top:${layout.hub.y}%" aria-hidden="true"><svg class="junction-art" viewBox="0 0 100 100"><path class="junction-foot" d="M28 6h44l22 22v44L72 94H28L6 72V28Z"/><path class="junction-frame" d="M30 10h40l20 20v40L70 90H30L10 70V30Z"/><circle class="junction-well" cx="50" cy="50" r="29"/><circle class="junction-track" cx="50" cy="50" r="37"/><path class="junction-mounts" d="M28 19l6 6m32 0l6 -6M19 72l6 -6m41 0l6 6M48 11h4m-4 78h4"/></svg><span>HUB</span></div>` : '';
  const markup = `<svg class="map-corridors" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${corridors.join('')}<path class="map-route-preview"/></svg>` + hub + cellHtml;
  // Interior movement can change while the public schematic stays identical.
  // Preserve focus and the in-flight animation on these repeated snapshots.
  if (map._schematic === markup && map.childElementCount && !G.isMoving) {
    window.dispatchEvent(new Event('station-rendered'));
    return;
  }
  map._schematic = markup;
  map.innerHTML = markup;
  map.onpointerover=event=>previewStationDestination(map,layout,event.target.closest('.room-cell'));
  map.onpointerleave=()=>previewStationDestination(map,layout,null);
  map._intentEvents?.abort();map._intentEvents=new AbortController();
  map.addEventListener('focusin',event=>previewStationDestination(map,layout,event.target.closest('.room-cell')),{signal:map._intentEvents.signal});
  map.addEventListener('focusout',event=>{if(!map.contains(event.relatedTarget))previewStationDestination(map,layout,null);},{signal:map._intentEvents.signal});
  if(focusedRoom)map.querySelector(`[data-room="${focusedRoom}"]`)?.focus({preventScroll:true});
  else if(hoveredRoom)previewStationDestination(map,layout,map.querySelector(`[data-room="${hoveredRoom}"]`));
  animateLocalMovement(map, route);
  window.dispatchEvent(new Event('station-rendered'));
}

