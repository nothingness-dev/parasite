const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const out=path.join(require('node:os').tmpdir(),'parasite-ui','layout-audit');
const states=['landing','appearance','create','join','how','lobby','crew','engineer','medic','alpha','janitor','detective','game','core','console','roster','radio-console','core-console','ghost','evidence','radio','sabotage','meeting','voting','results','gameover','pause','exit','wires','memory','code','stabilize','scan','reboot'];
(async()=>{
 const browser=await chromium.launch({headless:true,ignoreDefaultArgs:['--hide-scrollbars']});const failures=[],errors=[];let captures=0;
 try{
  fs.mkdirSync(out,{recursive:true});
  const page=await browser.newPage({reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000',{waitUntil:'networkidle'});
  for(const [width,height]of [[1024,768],[1280,720],[1440,900],[1586,992],[1920,1080]]){
   await page.setViewportSize({width,height});
   for(const state of states){
    await page.evaluate(state=>{
     closeMinigame(false);closeGameExitDialog(false);setChatOpen(false);closeSabotagePanel(false);closeEvidence(false,true);closeGamePanel(false);
     if(!document.getElementById('audio-settings-panel').hidden)toggleAudioSettingsPanel();
     const players=Array.from({length:10},(_,i)=>({id:'fixture-'+i,name:i===0?'Containment Operator':i===1?'ABCDEFGHIJKLMNOPQRST':'Crew '+(i+1),isAlive:true,currentRoom:'Lab'}));
     Object.assign(G,{playerId:players[0].id,playerName:players[0].name,roomId:'AUDIT1',players,isAlive:true,isHost:true,hostId:players[0].id,role:'parasite',variant:'alpha',currentRoom:'Lab',phase:'gameplay',roomPlayers:{Lab:players},visibleBodies:[],tasks:[],taskProgress:{total:0,completed:0,percent:0},settings:{taskCount:6,killCooldown:45000},map:{id:'outpost_ring',name:'Outpost Ring',adjacency:Object.fromEntries(ALL_ROOMS.map((r,i)=>[r,[ALL_ROOMS[(i+5)%6],ALL_ROOMS[(i+1)%6]]])),vents:[]}});
     if(['landing','create','join','how'].includes(state)){showScreen('screen-'+state);return;}
     if(state==='appearance'){showScreen('screen-landing');toggleAudioSettingsPanel();return;}
     if(state==='lobby'){renderLobby();showScreen('screen-lobby');return;}
     if(['crew','engineer','medic','alpha','janitor','detective'].includes(state)){renderRoleAssignment({role:['alpha','janitor'].includes(state)?'parasite':'human',variant:state==='crew'?null:state,tasks:[],parasiteIds:[]});showScreen('screen-role');return;}
     if(state==='voting'){G.votingPlayers=players;G.votedFor=players[1].id;renderVoteGrid(players);updateVoteProgress(2,10);showScreen('screen-voting');return;}
     if(state==='results'){renderVotingResults({ejected:true,ejectedName:players[1].name,wasParasite:false,votes:{'fixture-1':6},duration:120000});return;}
     if(state==='meeting'){renderMeetingPreview();showScreen('screen-meeting');document.getElementById('meeting-context-caller').textContent=players[1].name;return;}
     if(state==='gameover'){socket.listeners('game_over')[0]({winner:'humans',reason:'Layout fixture',players:players.map((p,i)=>({...p,alive:true,role:i===1?'parasite':'human'})),timeline:[]});return;}
     if(state==='core'||state==='core-console')G.map={...G.map,id:'station_core',name:'Station Core',adjacency:Object.fromEntries(ALL_ROOMS.map(r=>[r,ALL_ROOMS.filter(other=>other!==r)]))};
     if(state==='ghost')G.isAlive=false;
     showScreen('screen-game');renderStationMap();renderActionBar();updateTaskPanel();updateHUD();
     initDeadOverlay();
     if(['console','core-console','radio-console'].includes(state))switchPanel('tasks');
     if(state==='roster')switchPanel('players');
     if(state==='radio'||state==='radio-console')setChatOpen(true);
     else if(state==='evidence'){addClueEvent('evidence','Layout fixture: observation available to this player.',12);toggleEvidence();}
     else if(state==='sabotage')openSabotagePanel();
     else if(state==='pause')openPause();
     else if(state==='exit')requestGameExit();
     else if(!['game','core','console','roster','core-console','radio-console','ghost','radio','sabotage','evidence'].includes(state))openMinigame({id:'layout-fixture',name:'Instrument: '+state,room:'Lab',minigame:state});
    },state);
    if(state==='evidence')await page.locator('#evidence-overlay.is-open').waitFor();
    await page.waitForTimeout(70);
    await page.evaluate(()=>window.scrollTo(0,0));
    const issues=await page.evaluate(()=>{
     const issues=[];const visible=n=>n.checkVisibility({checkVisibilityCSS:true})&&!n.closest('[hidden],.hidden,[inert]');
     const name=n=>n.id?'#'+n.id:n.tagName.toLowerCase()+'.'+String(n.className).replaceAll(' ','.');
     const active=document.querySelector('.screen.active:not(.fade-out)');
     const controls=document.getElementById('audio-controls');
     const audioDock=controls.parentElement;
     if(document.documentElement.scrollWidth>innerWidth+2)issues.push('document horizontal overflow');
     if(active?.id==='screen-game'){
      if(visible(controls))issues.push('audio controls float over gameplay');
     }else if(!active?.contains(controls)||!audioDock.hasAttribute('data-audio-dock')||!visible(controls)){
      issues.push('audio controls are missing from the active panel');
     }
     if(active?.id==='screen-landing'){
      const intro=document.querySelector('.landing-intro').getBoundingClientRect();
      const briefing=document.querySelector('.dossier-card').getBoundingClientRect();
      const actions=document.querySelector('.landing-actions').getBoundingClientRect();
      const buttons=controls.getBoundingClientRect();
      if(Math.abs(intro.top-briefing.top)>1||Math.abs(intro.width-briefing.width)>1||Math.abs(buttons.bottom-briefing.bottom)>1)issues.push('landing columns do not align');
      if(controls.parentElement.id!=='landing-audio'||buttons.top<actions.bottom||Math.abs(buttons.right-actions.right)>1)issues.push('landing utilities are outside the action column');
      if(document.documentElement.scrollHeight>innerHeight+2)issues.push('landing needs scrolling at desktop size');
      const settings=document.getElementById('audio-settings-panel');
      if(visible(settings)){
       const box=settings.getBoundingClientRect();
       if(box.left<intro.left-1||box.right>intro.right+1||box.top<0||box.bottom>buttons.top)issues.push('landing settings escape their column');
      }
     }
     if(document.getElementById('screen-meeting').classList.contains('active')){
      const timer=document.querySelector('.meeting-timer-row').getBoundingClientRect();
      const roster=document.querySelector('.meeting-vote-wrap').getBoundingClientRect();
      const chat=document.querySelector('.meeting-chat-wrap').getBoundingClientRect();
      if(Math.abs(timer.left-roster.left)>1||Math.abs(timer.right-roster.right)>1||Math.abs(chat.bottom-roster.bottom)>1)issues.push('meeting cards do not share a grid');
      const list=document.getElementById('vote-preview');
      const scrollbar=getComputedStyle(list,'::-webkit-scrollbar');
      const arrows=getComputedStyle(list,'::-webkit-scrollbar-button');
      const listStyle=getComputedStyle(list);
      if(list.scrollHeight<=list.clientHeight||listStyle.overflowY!=='auto'||list.tabIndex!==0)issues.push('crew list cannot scroll independently');
      if(scrollbar.width!=='6px'||arrows.display!=='none'||listStyle.scrollbarColor!=='auto'||listStyle.scrollbarWidth!=='auto')issues.push('crew list displays a default scrollbar');
     }
     const roots='.screen.active,.modal-overlay:not(.hidden),.game-exit-dialog:not(.hidden)';
     for(const node of document.querySelectorAll(roots))for(const n of node.querySelectorAll('*')){
      if(!visible(n)||n instanceof SVGElement||n.clientWidth<2)continue;
      const style=getComputedStyle(n);
      if(n.scrollWidth>n.clientWidth+2&&style.overflowX==='visible')issues.push('content overflow '+name(n));
      if(n.matches('button,.role-desc,.rc-detail,.pause-sub')&&n.scrollHeight>n.clientHeight+2&&style.overflowY==='visible')issues.push('vertical content overflow '+name(n));
     }
     const panels='.landing-inner,.landing-intro,.landing-actions,.dossier-card,[data-audio-dock],.role-card,.role-card-body,.pause-card,.modal-box,.modal-header,.game-exit-card,.form-card,.lobby-inner,.room-badge,.player-card,.vote-card,.meeting-player,.meeting-header,.meeting-body,.hud-left,.hud-tabs,.action-controls,.sabotage-detail';
     for(const panel of document.querySelectorAll(panels)){
      if(!visible(panel))continue;const box=panel.getBoundingClientRect();
      for(const child of panel.children){
       if(!visible(child)||child instanceof SVGElement||child.matches('.vote-check,.organic-panel-shape'))continue;
       const b=child.getBoundingClientRect();
       if(b.width&&b.height&&(b.left<box.left-2||b.right>box.right+2||b.top<box.top-2||b.bottom>box.bottom+2))issues.push('outside '+name(panel)+' > '+name(child));
      }
     }
     for(const panel of document.querySelectorAll('#chat-panel,#sabotage-panel,.modal-box,.game-exit-card,.evidence-drawer')){
      if(!visible(panel))continue;const r=panel.getBoundingClientRect();
      if(r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1)issues.push('panel outside viewport '+name(panel));
     }
     const side=document.getElementById('side-panel').getBoundingClientRect();
     const rooms=[...document.querySelectorAll('.screen.active .room-cell')];
     for(let i=0;i<rooms.length;i++)for(let j=i+1;j<rooms.length;j++){
      const a=rooms[i].getBoundingClientRect(),b=rooms[j].getBoundingClientRect();
      if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)issues.push('overlapping map rooms');
     }
     const dock=document.getElementById('action-controls').getBoundingClientRect();
     for(const p of document.querySelectorAll('#chat-panel,#sabotage-panel'))if(visible(p)){
      const b=p.getBoundingClientRect();
      if(p.id==='sabotage-panel'&&(Math.abs(b.left-side.left)>2||Math.abs(b.width-side.width)>2))issues.push('panel misaligned with rail '+name(p));
      if(p.id==='chat-panel'){
       if(!p.matches(':modal')||b.left<8||Math.abs(innerWidth-b.right-b.left)>2||Math.abs(innerHeight-b.bottom-b.left)>2)issues.push('chat does not float evenly above the bottom edge');
      }
      if(p.id==='sabotage-panel'&&Math.min(b.right,dock.right)-Math.max(b.left,dock.left)>2&&Math.min(b.bottom,dock.bottom)-Math.max(b.top,dock.top)>2)issues.push('panel overlaps actions '+name(p));
     }
     return [...new Set(issues)];
    });
    if(issues.length)failures.push({state,width,height,issues});
    if(width===1440){await page.screenshot({path:path.join(out,state+'.png'),fullPage:true,style:'#toast-container{visibility:hidden}'});captures++;}
   }
  }
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({cases:states.length*5,captures,failures,errors},null,2));
  console.log(JSON.stringify({cases:states.length*5,failures,errors},null,2));
  if(failures.length||errors.length)process.exitCode=1;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
