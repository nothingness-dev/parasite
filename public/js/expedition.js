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
  const drill=dialog('drill','Training bay');
  const deck=document.createElement('div');deck.className='drill-deck';
  const paintDeck=()=>deck.innerHTML=Suits.draw('#80fee0',Suits.look)+'<i>▤</i>';
  paintDeck();document.addEventListener('crew-sprite-ready',paintDeck,{once:true});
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
    const prompts=['Walk to the terminal. Tap the deck or use →.','Use the terminal to restore power.',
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
  deck.onclick=walk;
  drill.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
    if(document.documentElement.dataset.letters==='off'&&e.code.startsWith('Key'))return;
    const code=window.flightCode?.(e.code)??e.code;
    if(['ArrowRight','KeyD'].includes(code)){e.preventDefault();walk()}
    if(!e.repeat&&(([1,7].includes(step)&&code==='Key'+by('use-key').value)||(step===4&&code==='KeyR')))lesson(step===4?9:step+1);
  });
  const practice=control('Training bay',()=>{lesson(0);drill.showModal()});
  document.querySelector('.landing-actions').append(practice);
  const strip=document.createElement('div');
  strip.className='relay-strip';strip.setAttribute('aria-hidden','true');
  strip.innerHTML='<i></i> CONTAINMENT &nbsp; / &nbsp; SIGNAL LOST <em></em>';
  document.querySelector('.landing-intro').prepend(strip);
  const preview=by('suit-locker').querySelector('.turntable');
  const tools=document.createElement('div');tools.className='locker-tools';
  tools.append(control('Turn',()=>preview.classList.toggle('rear')),
    control('Lab / Reactor',()=>preview.classList.toggle('alarm')),
    control('Walk',()=>preview.classList.toggle('is-walking')),
    control('Reset',()=>{
      for(const select of by('suit-locker').querySelectorAll('select'))select.selectedIndex=0;
      preview.className='turntable';by('suit-locker').dispatchEvent(new Event('change'));
    }));
  preview.after(tools);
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
  let marked=false,reverse=false;
  const toggle=control('★ Saved',()=>{marked=!marked;apply()});
  const order=control('Oldest first',()=>{reverse=!reverse;apply()});
  filters.append(toggle,order);feed.before(filters);
  const clear=control('No matches · Reset filters',()=>{
    filter.value='';source.value='';marked=false;apply();filter.focus();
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
        !row.textContent.toLowerCase().includes(filter.value.toLowerCase().trim()));
    }
    const rows=[...feed.querySelectorAll('.clue-feed-item')];
    clear.hidden=!rows.length||rows.some(row=>!row.hidden);
    rows.sort((a,b)=>(a.dataset.sequence-b.dataset.sequence)*(reverse?-1:1));
    for(const [i,row] of rows.entries())if(feed.children[i]!==row)feed.insertBefore(row,feed.children[i]);
    feed.scrollTop=reverse?0:feed.scrollHeight;
  }
  function log(clues){
    const before=source.value;
    source.replaceChildren(new Option('All sources',''));
    for(const type of new Set(clues.map(c=>c.type)))source.add(new Option(type.replaceAll('_',' '),type,false,before===type));
    feed.querySelectorAll('.clue-feed-item').forEach((row,i)=>{
      row.dataset.sequence=i;
      const clue=clues[i];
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
  const ballot=dialog('confirm-vote','Confirm vote');
  let submit=null;
  ballot.querySelector('section').append(control('Change',()=>ballot.close()),control('Confirm vote',()=>{
    ballot.close();if(G.phase==='voting'&&socket.connected)submit?.();
  }));
  function confirmVote(target,fn){
    if(ballot.open)return;
    submit=fn;
    ballot.querySelector('p').textContent=target==='skip'?'Skip this vote?':'Vote to eject '+G.votingPlayers.find(p=>p.id===target)?.name+'?';
    ballot.showModal();
  }
  function screen(id){
    if(id!=='screen-voting'){ballot.close();submit=null}
    if(id!=='screen-landing')drill.close();
    if(['screen-landing','screen-role','screen-lobby'].includes(id)){
      filter.value='';marked=reverse=false;source.value='';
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
        if(!input.value.trim())input.value=saved[Number(select.value)].text.slice(0,input.maxLength>0?input.maxLength:180);
        input.focus();select.selectedIndex=0;
      };
      by('meeting-sub').after(select);
    }
  }
  return {screen,log,confirmVote};
})();
