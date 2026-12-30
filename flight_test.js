const {chromium}=require('playwright');
const {io}=require('socket.io-client');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {MAPS}=require('./server/utils/Constants');
const url=process.env.TEST_SERVER_URL||'http://127.0.0.1:3000';
const dir=process.env.UI_SCREENSHOT_DIR;
if(dir)fs.mkdirSync(dir,{recursive:true});
(async()=>{
  const b=await chromium.launch();
  const peers=[];
  const errors=[];
  const p=await b.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  p.setDefaultTimeout(7000);
  const shot=async n=>{
    if(!dir)return;
    await p.waitForTimeout(300);
    await p.screenshot({path:dir+'/'+n+'.png'});
  };
  const pos=()=>p.evaluate(()=>RoomExplorer.positionOf(G.playerId));
  const move=async k=>{await p.keyboard.down(k);await p.waitForTimeout(360);await p.keyboard.up(k);await p.waitForTimeout(260)};
  try{
    await p.goto(url);
    await p.click('#screen-landing .btn-primary');await p.fill('#create-name','Pulsar');
    await p.click('#btn-create-room');await p.waitForSelector('#screen-lobby.active');
    const roomId=await p.innerText('#lobby-room-code');
    for(let i=0;i<3;i++){
      const s=io(url,{transports:['websocket']});peers.push(s);
      await new Promise((ok,no)=>{
        s.once('room_joined',ok);s.once('error',no);
        s.emit('join_room',{roomId,playerName:['Atlas','Kepler','Helix'][i]});
      });
    }
    await p.click('#btn-start-round');await p.waitForSelector('.map-key',{timeout:14000});
    await p.waitForFunction(()=>G.roomPlayers.Lab?.length===4);
    await p.evaluate(()=>{window.motionReplies=[];socket.on('room_walk',d=>{if(d.playerId===G.playerId)motionReplies.push(d)})});
    const before=await pos();
    await p.locator('.interior-walk-surface').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,clientX:480,clientY:320})));
    await p.locator('.interior-object[data-action=meeting]').evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1})));
    await p.waitForTimeout(140);
    assert.equal(await p.evaluate(()=>motionReplies.length),0,'floor and distant equipment clicks must not send movement');
    await move('d');
    const after=await pos();
    const startPoint=await p.evaluate(()=>motionReplies[0]?.path[0]);
    assert.deepEqual(before,startPoint,'opening a room must adopt the server spawn before steering');
    assert(after.x>before.x+50&&after.x<before.x+250);
    assert(await p.evaluate(()=>motionReplies.some(r=>r.steering)&&motionReplies.at(-1).duration===0));
    console.log('PASS authoritative steering',before,after);
    await p.keyboard.down('a');await p.waitForTimeout(130);
    await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
    await p.keyboard.up('a');await p.waitForTimeout(300);
    const stopped=await pos();await p.waitForTimeout(250);assert.deepEqual(await pos(),stopped);
    await p.keyboard.press('c');await p.waitForSelector('#chat-panel[open]');
    await p.locator('#chat-input').pressSequentially('wasdteqrc');
    assert.deepEqual(await pos(),stopped);
    await p.keyboard.press('Escape');await p.waitForSelector('#chat-panel',{state:'hidden'});
    console.log('PASS blur and chat isolation');
    await p.focus('.interior-walk-surface');await p.keyboard.press('Tab');await p.waitForSelector('#station-map');
    await p.keyboard.press('Tab');await p.waitForSelector('.map-key');
    await p.keyboard.press('t');await p.waitForSelector('#side-panel[aria-hidden=false]');
    await shot('mission');await p.keyboard.press('Escape');
    await p.keyboard.press('q');await p.waitForSelector('#evidence-overlay.is-open');await p.keyboard.press('Escape');
    await p.waitForSelector('#evidence-overlay',{state:'hidden'});
    await p.click('#btn-actions');await shot('actions');
    await p.keyboard.press('Escape');
    await p.waitForSelector('#mission-actions[open]',{state:'detached'});
    await p.keyboard.press('Escape');
    await p.waitForSelector('#screen-pause.active');
    await p.locator('#pause-utils button',{hasText:'Flight controls'}).click();
    await p.waitForSelector('#flight-help[open]');
    await shot('controls');
    await p.selectOption('#use-key','X');
    assert.equal(await p.locator('#flight-help kbd').first().textContent(),'X');
    await p.selectOption('#use-key','E');
    await p.check('[data-pref=expanded]');
    await p.keyboard.press('Escape');
    await p.waitForSelector('#flight-help[open]',{state:'detached'});
    await p.click('#screen-pause button:has-text("Resume")');
    await p.waitForSelector('#screen-game.active');
    await p.waitForSelector('.hud-tab[data-panel=chat]');
    await shot('expanded');
    await p.keyboard.press('Escape');
    await p.waitForSelector('#screen-pause.active');
    await p.locator('#pause-utils button',{hasText:'Flight controls'}).click();
    await p.waitForSelector('#flight-help[open]');
    await p.uncheck('[data-pref=expanded]');await p.keyboard.press('Escape');
    await p.waitForSelector('#flight-help[open]',{state:'detached'});
    await p.click('#screen-pause button:has-text("Resume")');
    await p.waitForSelector('#screen-game.active');
    console.log('PASS Tab, mission, evidence and command menu');
    for(const [width,height] of [[320,568],[360,800],[375,812],[390,844],[412,915],[430,932],[640,360],[844,390],[915,412],[768,1024],[1024,768],[1280,720],[1366,768],[1440,900],[1536,864],[1920,1080],[2560,1440],[3440,1440],[5120,1440]]){
      await p.setViewportSize({width,height});await p.waitForTimeout(110);
      assert.deepEqual(await p.locator('#room-interior').boundingBox(),{x:0,y:0,width,height});
      const actions=await p.locator('#btn-actions').boundingBox();
      assert(actions.x>=0&&actions.y>=0&&actions.x+actions.width<=width&&actions.y+actions.height<=height,'actions at '+width);
      const avatar=await p.locator('.is-self .interior-suit').boundingBox();
      assert(avatar.x>=0&&avatar.y>=0&&avatar.x+avatar.width<=width&&avatar.y+avatar.height<=height,'camera at '+width);
      if([390,768,5120,3440,640].includes(width))await shot('display-'+width);
      if(width===390){
        assert.equal(await p.locator('.stick').isVisible(),false,'narrow desktop must hide touch stick by default');
        await p.evaluate(()=>{document.getElementById('screen-game').dataset.showPad='on'});
        const pad=await p.locator('.stick').boundingBox(),x=pad.x+pad.width/2,y=pad.y+pad.height/2;
        const origin=await pos();
        await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+(origin.x>600?-36:36),y);
        await p.waitForTimeout(260);await p.mouse.up();await p.waitForTimeout(300);
        assert.deepEqual(await pos(),origin,'mouse drag must not steer the touch stick');
        const session=await p.context().newCDPSession(p);
        const touch=(type,points)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:points});
        await touch('touchStart',[{x,y,id:1}]);
        await touch('touchMove',[{x:x+(origin.x>696?-36:36),y,id:1}]);
        await p.waitForTimeout(270);await touch('touchEnd',[]);await p.waitForTimeout(300);
        assert(Math.abs((await pos()).x-origin.x)>25);
        await session.detach();
        await p.evaluate(()=>{document.getElementById('screen-game').dataset.showPad='off'});
      }
    }
    console.log('PASS screen matrix, camera bounds and pointer joystick');
    await p.setViewportSize({width:1366,height:768});
    await p.evaluate(()=>moveToRoom('Reactor'));
    await p.waitForSelector('#flight-passage');
    await p.waitForTimeout(600);
    await p.keyboard.press('a');
    await p.waitForFunction(()=>G.movementRoute?.turnAt!=null);
    await shot('turn');
    await p.waitForFunction(()=>!G.isMoving&&G.currentRoom==='Lab');
    await p.waitForTimeout(2150);
    await p.evaluate(()=>moveToRoom('Reactor'));
    await p.waitForSelector('#flight-passage');
    await p.waitForTimeout(600);
    await p.keyboard.press(await p.evaluate(()=>G.movementRoute.pad<0?'w':'s'));
    await p.waitForFunction(()=>G.movementRoute?.charged);
    await shot('passage');
    await p.waitForFunction(()=>G.currentRoom==='Reactor'&&!G.isMoving);
    await p.waitForSelector('#flight-passage',{state:'hidden'});
    await p.waitForSelector('.map-key');
    await shot('arrival');await p.reload();
    await p.waitForSelector('.map-key');assert.equal(await p.evaluate(()=>G.currentRoom),'Reactor');
    console.log('PASS live travel and restored camera');
    // Use a separate fixture for deterministic inspection of every gate state.
    await p.evaluate(map=>{
      RoomExplorer.reset();
      Object.assign(G,{playerId:'pilot',players:[{id:'pilot',name:'Pilot',isAlive:true}],roomPlayers:{Lab:[{id:'pilot',name:'Pilot',isAlive:true}]},currentRoom:'Lab',map:{...map,id:'station_core'},role:'human',variant:null,tasks:[],doors:{}});
      renderStationMap();RoomExplorer.open();
      window.pose=(edge,dist,locked=false)=>{
        const scene=RoomPaths.layout('Lab');
        const dest=G.map.adjacency.Lab.find(d=>RoomPaths.wallEdge(scene,RoomPaths.actionPoint(scene,'exit',d))===edge);
        const point=RoomPaths.actionPoint(scene,'exit',dest);
        const [dx,dy]={left:[1,0],right:[-1,0],top:[0,1],bottom:[0,-1]}[edge];
        const to=RoomPaths.project(scene,{x:point.x+dx*dist,y:point.y+dy*dist});
        G.doors={[dest]:locked};
        G.roomPlayers.Lab[0].interior={room:'Lab',path:[to],to,duration:0,startedAt:Date.now()};
        RoomExplorer.render();
        return dest;
      };
    },MAPS.station_core);
    for(const edge of ['top','right','bottom','left']){
      for(const [state,distance] of [['closed',150],['open',40],['locked',40]]){
        const dest=await p.evaluate(([e,d,l])=>pose(e,d,l),[edge,distance,state==='locked']);
        const door=p.locator('.interior-object[data-room="'+dest+'"]');
        assert.equal(await door.isDisabled(),state==='locked');
        assert.equal(await door.evaluate(d=>d.classList.contains('passing')),state==='open');
        if(state==='locked')assert.equal(await door.evaluate(d=>getComputedStyle(d).opacity),'1');
        await shot('gate-'+edge+'-'+state);
      }
    }
    await p.emulateMedia({reducedMotion:'no-preference'});
    for(const [name,x,y] of [['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]]){
      await p.evaluate(([x,y])=>{
        const m=RoomPaths.steer(RoomPaths.layout('Lab'),{x:350,y:290},{x,y});
        G.roomPlayers.Lab[0].interior={room:'Lab',...m};
        RoomExplorer.render();
      },[x,y]);
      await p.waitForTimeout(95);
      if(dir)await p.screenshot({path:dir+'/walk-'+name+'.png'});
      await p.waitForTimeout(140);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS open, closed and locked gates for all four walls');
  }catch(e){await shot('failure');throw e}
  finally{for(const peer of peers)peer.disconnect();await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
