const {chromium}=require('playwright');
const {io}=require('socket.io-client');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url=process.env.TEST_SERVER_URL||'http://127.0.0.1:3000';
const dir=process.env.UI_SCREENSHOT_DIR;
if(dir)fs.mkdirSync(dir,{recursive:true});
(async()=>{
  const b=await chromium.launch();
  const peers=[];
  const errors=[];
  const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'no-preference'});
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  p.setDefaultTimeout(7000);
  const shot=async n=>{
    if(!dir)return;
    await p.waitForTimeout(300);
    await p.screenshot({path:dir+'/'+n+'.png'});
  };
  const pos=()=>p.evaluate(()=>RoomExplorer.positionOf(G.playerId));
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
    const session=await p.context().newCDPSession(p);
    const touch=async(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
    await p.waitForTimeout(500);
    const origin=await pos();
    const rect=await p.locator('.stick').boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    await touch('touchStart',x,y);await touch('touchMove',x+(origin.x>600?-32:32),y);
    await p.waitForTimeout(370);await touch('touchEnd');await p.waitForTimeout(330);
    const stopped=await pos();assert(Math.abs(stopped.x-origin.x)>25);
    await p.waitForTimeout(220);assert.deepEqual(await pos(),stopped);
    await shot('touch');
    console.log('PASS touch dispatch',origin,stopped);
    await p.tap('#btn-actions');await p.getByRole('button',{name:'Chat',exact:true}).filter({visible:true}).last().tap();
    await p.waitForSelector('#chat-panel[open]');await shot('touch-chat');
    await p.tap('.chat-close');await p.waitForSelector('#chat-panel',{state:'hidden'});
    await p.tap('#btn-actions');await p.getByRole('button',{name:'Tasks',exact:true}).filter({visible:true}).last().tap();
    await p.waitForSelector('#side-panel.open');await shot('touch-mission');
    await p.keyboard.press('Escape');
    await p.tap('#btn-actions');await p.getByRole('button',{name:'Evidence',exact:true}).filter({visible:true}).last().tap();
    await p.waitForSelector('#evidence-overlay.is-open');await shot('touch-evidence');await p.keyboard.press('Escape');
    await p.waitForSelector('#evidence-overlay',{state:'hidden'});
    await p.tap('#btn-actions');await p.getByRole('button',{name:'Crew',exact:true}).filter({visible:true}).last().tap();
    await p.waitForSelector('#side-panel.open');await shot('touch-crew');await p.keyboard.press('Escape');
    console.log('PASS four mobile overlays');
    await p.setViewportSize({width:844,height:390});await shot('rotated');
    if(await p.evaluate(()=>document.fullscreenEnabled)){
      await p.keyboard.press('Escape');await p.waitForSelector('#screen-pause.active');
      await p.locator('#pause-utils').getByRole('button',{name:'Fullscreen',exact:true}).tap();
      await p.waitForFunction(()=>!!document.fullscreenElement);
      await p.locator('#pause-utils').getByRole('button',{name:'Windowed',exact:true}).tap();
      await p.waitForFunction(()=>!document.fullscreenElement);
      await p.click('#screen-pause button:has-text("Resume")');
      await p.waitForSelector('#screen-game.active');
      console.log('PASS full screen round trip');
    }
    assert.deepEqual(errors,[]);
  }catch(e){await shot('failure');throw e}
  finally{for(const peer of peers)peer.disconnect();await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
