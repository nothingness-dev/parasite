const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const out=path.join(require('node:os').tmpdir(),'parasite-ui','layout-audit');
const states=['landing','appearance','create','join','how','lobby','crew','engineer','medic','alpha','janitor','detective','game','core','console','roster','radio-console','core-console','ghost','evidence','radio','sabotage','meeting','voting','results','gameover','pause','exit','wires','memory','code','stabilize','scan','reboot'];
(async()=>{
 const browser=await chromium.launch({headless:true});const failures=[],errors=[];let captures=0;
 try{
  fs.mkdirSync(out,{recursive:true});
  const page=await browser.newPage({reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3000',{waitUntil:'networkidle'});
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
    await page.waitForTimeout(70);
    await page.evaluate(()=>window.scrollTo(0,0));
    const issues=await page.evaluate(()=>{
     const issues=[];const visible=n=>n.checkVisibility({checkVisibilityCSS:true})&&!n.closest('[hidden],.hidden,[inert]');
     const name=n=>n.id?'#'+n.id:n.tagName.toLowerCase()+'.'+String(n.className).replaceAll(' ','.');
     if(document.documentElement.scrollWidth>innerWidth+2)issues.push('document horizontal overflow');
     const roots='.screen.active,.modal-overlay:not(.hidden),.game-exit-dialog:not(.hidden)';
     for(const node of document.querySelectorAll(roots))for(const n of node.querySelectorAll('*')){
      if(!visible(n)||n instanceof SVGElement||n.clientWidth<2)continue;
      const style=getComputedStyle(n);
      if(n.scrollWidth>n.clientWidth+2&&style.overflowX==='visible')issues.push('content overflow '+name(n));
      if(n.matches('button,.role-desc,.rc-detail,.pause-sub')&&n.scrollHeight>n.clientHeight+2&&style.overflowY==='visible')issues.push('vertical content overflow '+name(n));
     }
     const panels='.role-card,.role-card-body,.role-hud,.pause-card,.modal-box,.modal-header,.game-exit-card,.form-card,.lobby-inner,.room-badge,.player-card,.vote-card,.meeting-player,.meeting-header,.meeting-body,.hud-left,.hud-tabs,.action-controls,.sabotage-detail';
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
       const map=document.getElementById('station-map').getBoundingClientRect();
       if(Math.abs(b.left-map.left)>2||Math.abs(b.width-map.width)>2||b.bottom>dock.top-16)issues.push('chat outside workspace or covering actions');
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
