// Briefing, offline drills and private annotations never emit room events.
window.Expedition=(()=>{
  const by=id=>document.getElementById(id);
  const control=(name,action)=>{
    const node=document.createElement('button');
    node.className='expedition-btn';node.type='button';node.textContent=name;node.onclick=action;
    return node;
  };
  function dialog(id,title){
    const box=document.createElement('dialog');
    box.className='ship-dialog';box.id=id;
    box.setAttribute('aria-label',title);
    box.innerHTML=`<h2>${title}</h2><p aria-live="polite"></p><section></section>`;
    box.onkeydown=e=>e.stopPropagation();
    document.body.append(box);return box;
  }
  // Assembly is an optional lobby view. All round controls stay on the original roster.
  const hall=dialog('assembly','Departure hall');
  const floor=document.createElement('div');
  floor.className='assembly-floor';
  const pad=document.createElement('div');
  pad.className='assembly-dpad';
  pad.setAttribute('role','group');
  pad.setAttribute('aria-label','Move on launch bay');
  const rails=hall.querySelector('section');
  rails.className='assembly-actions';
  rails.before(floor,pad);
  const positions=new Map();
  const facings=new Map();
  const stepped=new Set();
  function drawHall(){
    if(!hall.open)return;
    const map=G.settings.mapId==='outpost_ring'?'Outpost Ring':'Station Core';
    const sealed=document.documentElement.dataset.privacy==='sealed';
    hall.querySelector('p').textContent=map+' · '+(sealed?'••••••':G.roomId)+' · WASD / Arrows / D-pad';
    floor.replaceChildren();
    G.players.forEach((p,i)=>{
      const [x,y]=positions.get(p.id)||[i%5,Math.floor(i/5)+1];
      const face=facings.get(p.id)||{facing:'front',left:false};
      const suit=document.createElement('span');
      suit.className='assembly-crew'+(p.id===G.playerId?' assembly-self':'')+(p.ready?' is-ready':'')+(face.left?' faces-left':'')+(stepped.has(p.id)?' is-stepping':'');
      suit.dataset.facing=face.facing;
      suit.style.gridArea=(y+1)+' / '+(x+1);
      suit.innerHTML=flightSuit(playerColor(p.crewSeat??i),p.id,p);
      const label=document.createElement('b');
      label.textContent=(p.ready?'✓ ':'')+(p.id===G.playerId?'You':sealed?'Crew '+(i+1):p.name);
      label.dir='auto';suit.append(label);suit.title=label.textContent;
      floor.append(suit);
    });
    readyButton.textContent=by('crew-ready').textContent;
    readyButton.setAttribute('aria-pressed',by('crew-ready').getAttribute('aria-pressed')||'false');
    hostButton.hidden=!G.isHost||by('lobby-settings-editor').classList.contains('hidden');
    launchButton.hidden=!G.isHost||by('host-controls').classList.contains('hidden');
    launchButton.disabled=by('btn-start-round').disabled;
  }
  const stepHall=direction=>{
    if(hall.open&&socket.connected&&G.phase==='lobby')
      socket.emit('assembly_step',{roomId:G.roomId,playerId:G.playerId,direction});
  };
  const dpadItems=[['Up','↑','assembly-up'],['Left','←','assembly-left'],['Down','↓','assembly-down'],['Right','→','assembly-right']];
  for(const [name,glyph,cls] of dpadItems){
    const btn=control(glyph,()=>stepHall(name));
    btn.classList.add(cls);
    btn.setAttribute('aria-label',name);
    pad.append(btn);
  }
  hall.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
    if(/^Arrow(Left|Right|Up|Down)$/.test(e.key)){
      e.preventDefault();stepHall(e.key.slice(5));return;
    }
    if(document.documentElement.dataset.letters==='off')return;
    const code=window.flightCode?.(e.code)??e.code;
    const wasd={KeyW:'Up',KeyA:'Left',KeyS:'Down',KeyD:'Right'}[code];
    if(wasd){e.preventDefault();stepHall(wasd);}
  });
  const readyButton=control('Ready',()=>by('crew-ready').click());
  const hostButton=control('Terminal',()=>{
    if(!G.isHost)return;
    hall.close();by('lobby-settings-editor').open=true;by('lobby-map').focus();
  });
  const launchButton=control('Deploy',()=>{if(!G.isHost)return;by('btn-start-round').click();});
  rails.append(readyButton,control('Suit',()=>(by('lobby-suit')||document.querySelector('.locker-launch'))?.click()),
    hostButton,launchButton,control('Roster',()=>hall.close()));
  const hallButton=control('Hall',()=>{hall.showModal();drawHall();
    if(socket.connected)socket.emit('assembly_view',{roomId:G.roomId,playerId:G.playerId})});
  hallButton.id='lobby-hall';
  by('crew-ready').after(hallButton);
  socket.on('assembly_positions',data=>{
    if(G.phase!=='lobby'||data.roomId!==G.roomId)return;
    const nextIds=new Set();
    stepped.clear();
    for(const p of data.players){
      nextIds.add(p.id);
      const prev=positions.get(p.id);
      if(prev&&(prev[0]!==p.x||prev[1]!==p.y)){
        const dx=p.x-prev[0],dy=p.y-prev[1];
        facings.set(p.id,dx?{facing:'side',left:dx<0}:{facing:dy<0?'back':'front',left:false});
        stepped.add(p.id);
      }
      positions.set(p.id,[p.x,p.y]);
    }
    for(const id of positions.keys())if(!nextIds.has(id)){positions.delete(id);facings.delete(id);}
    drawHall();
  });
  socket.on('phase_changed',data=>{if(data?.phase!=='lobby'&&hall.open)hall.close();});
  socket.on('left_room',()=>{positions.clear();facings.clear();stepped.clear();if(hall.open)hall.close();});
  socket.on('room_settings_updated',drawHall);
  socket.on('crew_readiness',drawHall);
  socket.on('player_left',drawHall);
  socket.on('player_joined',drawHall);
  new MutationObserver(drawHall).observe(by('lobby-players'),{childList:true});
  const drill=dialog('drill','Training bay');
  const deck=document.createElement('div');deck.className='drill-deck';
  const paintDeck=()=>{
    const old=deck.querySelector('.flight-suit'),node=document.createElement('span');
    node.innerHTML=Suits.draw(Suits.color(),Suits.look,Suits.seat());const sprite=node.firstElementChild;if(!sprite)return;
    if(old){sprite.style.cssText=old.style.cssText;old.replaceWith(sprite);}else deck.append(sprite);
    if(!deck.querySelector('i'))deck.insertAdjacentHTML('beforeend','<i>▤</i>');
  };
  paintDeck();document.addEventListener('crew-sprite-ready',paintDeck,{once:true});
  document.addEventListener('crew-suit-changed',paintDeck);
  function trainingDeck(room){
    const map=RoomPaths.layout(room,'outpost_ring');
    const terrain=Habitat.paint(map,room==='Lab'?['Reactor','Communications']:['Lab','Security']);
    if(!terrain)return;
    terrain.className='practice-floor';
    deck.querySelector('canvas')?.remove();
    deck.prepend(terrain);
  }
  const manual=drill.querySelector('p'),consoleRow=drill.querySelector('section');
  drill.insertBefore(deck,consoleRow);
  drill.append(control('Leave training',()=>drill.close()));
  // Private rehearsals reuse live inputs and cleanup, without a task handle.
  const rehearsal=dialog('station-practice','Instrument practice');
  const deckControls=rehearsal.querySelector('section');
  const selector=document.createElement('select');
  selector.ariaLabel='Practice station';
  for(const name of ['Wires','Memory','Code','Reboot','Stabilize','Calibrate','Scan','Encrypt','Cleanse','Restore','Delivery']){
    selector.add(new Option(name,name.toLowerCase()));
  }
  const startPractice=()=>{
    clearMinigameTimers();
    deckControls.replaceChildren();
    const kind=selector.value;
    rehearsal.dataset.instrument=kind;
    rehearsal.querySelector('p').textContent='Private drill · no task credit';
    ServiceBench.mount(deckControls,ServiceBench.order(kind,Date.now()),()=>{
      clearMinigameTimers();
      sfx('taskComplete');
      rehearsal.querySelector('p').textContent='Station online. Try a new order or return to the deck.';
      deckControls.replaceChildren();
      selector.focus();
    });
    Instruments.mount(deckControls,kind);
  };
  selector.onchange=startPractice;
  rehearsal.insertBefore(selector,deckControls);
  rehearsal.append(control('New order',startPractice),control('Back to drill',()=>rehearsal.close()));
  rehearsal.onclose=()=>{clearMinigameTimers();deckControls.replaceChildren()};
  drill.append(control('Practice instruments',()=>{startPractice();rehearsal.showModal()}));
  let step=0,x=12;
  function lesson(n){
    step=n;consoleRow.replaceChildren();
    const action=(label,next)=>consoleRow.append(control(label,()=>lesson(next)));
    const prompts=['Walk to the terminal. Use → or Step right.','Use the terminal to restore power.',
      'Start the backup circuit. Connect AUX before BUS.','AUX connected. Bring BUS online.',
      'A body was found. Report it to call the crew.','You saw the body, but nobody attacking. Choose how to vote.',
      'Drill complete. Use Actions for chat and missions. Keep your role private.',
      'Power restored. Open the east hatch to reach Reactor.',
      'The core is unstable. Signal for help or repair it alone. A signal reveals your location.',
      'Review your evidence. What did you actually observe?'];
    manual.textContent=prompts[n];
    if(n===0){trainingDeck('Lab');x=12;action('Step right',0);consoleRow.firstChild.onclick=walk}
    if(n===1)action('Use',2);
    if(n===2||n===3){
      consoleRow.append(control('AUX',()=>lesson(3)),control('BUS',()=>n===3?lesson(7):manual.textContent='Power missing. Start AUX first.'));
    }
    if(n===7){x=78;action('Open hatch',8)}
    if(n===8){
      trainingDeck('Reactor');x=18;
      action('Signal for help',4);action('Repair alone',4);
    }
    if(n===4)action('Report',9);
    if(n===9){
      action('I saw a body',5);
      consoleRow.append(control('Atlas attacked',()=>manual.textContent='That is a theory. You only saw a body.'));
    }
    if(n===5){action('Skip vote',6);consoleRow.append(control('Accuse Atlas',()=>manual.textContent='Presence alone is inconclusive. Try Skip.'))}
    if(n===6)action('Repeat',0);
    if(drill.open)consoleRow.querySelector('button')?.focus();
    deck.querySelector('svg').style.left=x+'%';
    deck.querySelector('i').textContent=n===4?'☠':n===7?'→':n===8?'⚙':n>=5?'✓':'▤';
  }
  function walk(){
    if(step)return;
    x+=16;deck.querySelector('svg').style.left=x+'%';
    if(x>=60)lesson(1);
  }
  drill.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
    if(document.documentElement.dataset.letters==='off'&&e.code.startsWith('Key'))return;
    const code=window.flightCode?.(e.code)??e.code;
    if(['ArrowRight','KeyD'].includes(code)){e.preventDefault();walk()}
    if(!e.repeat&&(([1,7].includes(step)&&code==='Key'+by('use-key').value)||(step===4&&code==='KeyR')))lesson(step===4?9:step+1);
  });
  const practice=control('Training bay',()=>{paintDeck();lesson(0);drill.showModal()});
  const howInstructions=document.querySelector('#screen-how .screen-instructions');
  const howBack=howInstructions?.querySelector('.btn-primary');
  if(howInstructions){
    const practiceRow=document.createElement('div');
    practiceRow.className='how-practice-row';
    practiceRow.append(practice);
    if(howBack)howInstructions.insertBefore(practiceRow,howBack);
    else howInstructions.append(practiceRow);
  }else{
    document.querySelector('.landing-actions').append(practice);
  }
  const strip=document.createElement('div');
  strip.className='relay-strip';strip.setAttribute('aria-hidden','true');
  strip.innerHTML='<i></i> CONTAINMENT &nbsp; / &nbsp; SIGNAL LOST <em></em>';
  document.querySelector('.landing-intro').prepend(strip);
  const preset=document.createElement('select');preset.id='shift';
  const profiles=[['Choose a round preset'],['First shift · 4 tasks, direct routes','station_core',4,50,45,25],
    ['Lockdown · 6 tasks, ring','outpost_ring',6,35,35,20],['Long watch · 8 tasks, ring','outpost_ring',8,55,60,30]];
  profiles.forEach(([label],i)=>preset.add(new Option(label,i)));
  preset.setAttribute('aria-label','Round presets');
  by('seg-par').parentNode.before(preset);
  preset.onchange=()=>{
    if(!preset.selectedIndex)return;
    const [,map,count,...seconds]=profiles[preset.selectedIndex];
    by('seg-map').querySelector(`[data-v="${map}"]`).click();
    by('seg-task').querySelector(`[data-v="${count}"]`).click();
    ['kill','discussion','voting'].forEach((key,i)=>by('create-'+key).value=seconds[i]);
    preset.selectedIndex=0;
  };
  const links=document.createElement('small');links.className='deck-links';
  by('seg-map').after(links);
  const describeMap=()=>links.textContent=by('create-map').value==='station_core'?
    '5 exits per room · direct travel in 3 s':'Rim 3.4 s · Security–Comms bridge 5.2 s · needs power';
  by('seg-map').addEventListener('click',()=>queueMicrotask(describeMap));describeMap();

  const routeDemo=document.createElement('details');
  routeDemo.className='route-demo';
  routeDemo.innerHTML='<summary>Explore exits and estimate a round</summary><label>Start in <select></select></label><output></output>';
  links.after(routeDemo);
  const origin=routeDemo.querySelector('select');
  const rooms=StationMapGeometry.rooms;
  for(const name of rooms)origin.add(new Option(name,name));
  function estimate(){
    const id=by('create-map').value;
    const ring=id==='outpost_ring';
    const routes=rooms.filter(name=>name!==origin.value&&(!ring||StationMapGeometry.ringLink(origin.value,name)));
    const times=routes.map(name=>name+' '+RoomPaths.passage(id,origin.value,name).duration/1000+'s');
    const discussion=Number(by('create-discussion').value)+Number(by('create-voting').value);
    const perTask=ring?32:25;
    const tasks=Number(by('create-tasks').value);
    routeDemo.querySelector('output').textContent=times.join(' · ')+'. About '+Math.ceil((tasks*perTask+discussion*2)/60)+' min assuming '+perTask+'s per task with travel and two full meetings. Sabotage and early wins change this.';
  }
  routeDemo.ontoggle=estimate;
  by('screen-create').addEventListener('input',estimate);
  by('screen-create').addEventListener('click',()=>queueMicrotask(estimate));
  // Annotations are tied to the observation object and expire with its feed.
  const starred=new WeakSet(),feed=by('clue-feed-list');
  const filters=document.createElement('div');filters.className='log-tools';
  filters.innerHTML='<input type="search" aria-label="Filter evidence" placeholder="Room or keyword"><select aria-label="Observation source"></select>';
  const filter=filters.firstChild,source=filters.lastChild;
  const room=document.createElement('select'),period=document.createElement('select');
  room.setAttribute('aria-label','Observed room');
  period.setAttribute('aria-label','Round time');
  for(const [label,value] of [['Any time',''],['First minute','early'],['After 1 min','late'],['No timestamp','unknown']])
    period.add(new Option(label,value));
  room.onchange=period.onchange=apply;
  filters.append(room,period);
  let marked=false,reverse=false;
  const toggle=control('★ Saved',()=>{marked=!marked;apply()});
  const order=control('Oldest first',()=>{reverse=!reverse;apply()});
  filters.append(toggle,order);feed.before(filters);
  const clear=control('No matches · Reset filters',()=>{
    filter.value=room.value=period.value=source.value='';marked=false;apply();filter.focus();
  });
  clear.hidden=true;
  filters.after(clear);
  filter.oninput=source.onchange=apply;
  function apply(){
    toggle.setAttribute('aria-pressed',String(marked));
    order.textContent=reverse?'Newest first':'Oldest first';
    for(const row of feed.querySelectorAll('.clue-feed-item')){
      row.hidden=!!((marked&&!row.classList.contains('flagged'))||
        (source.value&&source.value!==row.dataset.type)||
        (period.value&&period.value!==row.dataset.period)||
        (room.value&&room.value!==row.dataset.room)||
        !row.textContent.toLowerCase().includes(filter.value.toLowerCase().trim()));
    }
    const rows=[...feed.querySelectorAll('.clue-feed-item')];
    clear.hidden=!rows.length||rows.some(row=>!row.hidden);
    rows.sort((a,b)=>(a.dataset.sequence-b.dataset.sequence)*(reverse?-1:1));
    for(const [i,row] of rows.entries())if(feed.children[i]!==row)feed.insertBefore(row,feed.children[i]);
    feed.scrollTop=reverse?0:feed.scrollHeight;
  }
  function log(clues){
    const previousRoom=room.value;
    room.replaceChildren(new Option('All rooms',''));
    for(const name of new Set(clues.map(c=>c.room).filter(Boolean)))
      room.add(new Option(name,name,false,previousRoom===name));
    const before=source.value;
    source.replaceChildren(new Option('All sources',''));
    for(const type of new Set(clues.map(c=>c.type)))source.add(new Option(type.replaceAll('_',' '),type,false,before===type));
    feed.querySelectorAll('.clue-feed-item').forEach((row,i)=>{
      row.dataset.sequence=i;
      const clue=clues[i];
      if(!clue)return;
      row.dataset.period=!Number.isFinite(clue.t)?'unknown':clue.t<60?'early':'late';
      row.dataset.room=clue.room||'';
      const tag=document.createElement('strong');
      tag.textContent=['camera','inspect'].includes(clue.type)?'Private / '+clue.type:
        clue.type==='claim'?'Statement':'Log / '+clue.type.replaceAll('_',' ');
      const copy=row.querySelector('.clue-feed-copy');
      copy.dir='auto';copy.prepend(tag);
      if(clue.room&&Object.hasOwn(G.map?.adjacency||{},clue.room)){
        copy.append(control('Map · '+clue.room,()=>{
          closeEvidence(false,true);
          RoomExplorer.close();
          const cell=[...document.querySelectorAll('#station-map .room-cell')].find(el=>el.dataset.room===clue.room);
          if(cell){cell.tabIndex=-1;cell.focus({preventScroll:true});cell.scrollIntoView({block:'nearest',inline:'nearest'})}
        }));
      }
      const star=control('☆',()=>{
        if(starred.has(clue))starred.delete(clue);else starred.add(clue);
        refresh();apply();
      });
      const refresh=()=>{
        row.classList.toggle('flagged',starred.has(clue));
        star.textContent=starred.has(clue)?'★':'☆';star.setAttribute('aria-pressed',String(starred.has(clue)));
      };
      star.setAttribute('aria-label','Bookmark observation');refresh();
      row.querySelector('.clue-feed-icon').replaceWith(star);
    });
    apply();
  }
  const size=control('Size',()=>{
    const drawer=by('evidence-drawer');
    const next=({compact:'half',half:'full',full:'compact'})[drawer.dataset.size||'half'];
    drawer.dataset.size=next;
    size.textContent=next==='full'?'Fold':next==='compact'?'Half':'Full';
  });
  size.textContent='Full';
  size.title='Cycle evidence panel size';
  by('btn-close-evidence').before(size);
  const ballot=dialog('confirm-vote','Confirm vote');
  let submit=null,confirmTarget=null,confirmTrigger=null;
  const restoreConfirmFocus=()=>{
    if(confirmTrigger?.isConnected&&!confirmTrigger.disabled)confirmTrigger.focus({preventScroll:true});
    else if(confirmTarget==='skip')by('btn-skip-vote')?.focus({preventScroll:true});
    else document.querySelector(`.vote-card[data-id="${confirmTarget}"]:not(:disabled)`)?.focus({preventScroll:true});
    confirmTrigger=null;
  };
  ballot.addEventListener('close',()=>{
    if(G.phase==='voting')restoreConfirmFocus();
    else confirmTrigger=null;
    submit=null;confirmTarget=null;
  });
  ballot.querySelector('section').append(control('Change',()=>ballot.close()),control('Confirm vote',()=>{
    const fn=submit;
    if(G.phase!=='voting'){ballot.close();return;}
    if(!socket.connected){
      ballot.close();
      toast('Reconnect before submitting your vote.','warning');
      return;
    }
    ballot.close();
    fn?.();
  }));
  function confirmVote(target,fn){
    if(ballot.open)return;
    submit=fn;
    confirmTarget=target;
    confirmTrigger=document.activeElement instanceof HTMLElement?document.activeElement:null;
    ballot.querySelector('p').textContent=target==='skip'?'Skip this vote?':'Vote to eject '+(G.votingPlayers.find(p=>p.id===target)?.name||'this player')+'?';
    ballot.showModal();
  }
  function syncVoteTarget(players){
    if(!ballot.open||!confirmTarget||confirmTarget==='skip')return;
    if(!Array.isArray(players)||!players.some(p=>p.id===confirmTarget)){
      ballot.close();
      toast('That player left. Choose again or skip.','warning');
    }
  }
  function screen(id){
    if(id!=='screen-lobby'){hall.close();positions.clear();floor.replaceChildren();hall.querySelector('p').textContent=''}
    if(id!=='screen-voting'){ballot.close();submit=null;confirmTarget=null}
    if(id!=='screen-landing')drill.close();
    if(['screen-landing','screen-role','screen-lobby'].includes(id)){
      filter.value=period.value='';marked=reverse=false;source.replaceChildren();room.replaceChildren();clear.hidden=true;
    }
    if(id==='screen-meeting'){
      document.querySelector('#brief-clues')?.remove();
      const saved=G.clueEvents.filter(c=>starred.has(c));
      if(!saved.length||!G.isAlive)return;
      const select=document.createElement('select');select.id='brief-clues';
      select.setAttribute('aria-label','Draft a saved observation');
      select.add(new Option('Quote an observation…',''));
      saved.forEach((c,i)=>select.add(new Option(c.text,i)));
      select.onchange=()=>{
        if(!select.value)return;
        const input=by('meeting-chat-input');
        input.value=(input.value+(input.value?' ':'')+saved[Number(select.value)].text).slice(0,input.maxLength>0?input.maxLength:180);
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.focus();select.selectedIndex=0;
      };
      const composer=document.querySelector('.meeting-chat-wrap .chat-input-row');
      if(composer)composer.before(select);
      else by('meeting-sub').after(select);
    }
  }
  return {screen,log,confirmVote,syncVoteTarget};
})();
