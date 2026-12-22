const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { validLook, appearance, ensureSeats } = require('../server/core/SuitIdentity');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const once = (s,event) => new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{s.off(event,done);reject(new Error('Timeout: '+event));},10000);
  function done(value){clearTimeout(timer);resolve(value);}
  s.once(event,done);
});
let serial=0;
const emit = (s,event,payload) => {const requestId='test-'+(++serial);const result=once(s,'suit_equipped');s.emit(event,{...payload,requestId});return result.then(value=>{assert.equal(value.requestId,requestId);return value;});};
async function freePort(){
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));return port;
}
async function run(){
  const recipes=[];
  for(let h=0;h<6;h++)for(let v=0;v<6;v++)for(let p=0;p<5;p++)for(let m=0;m<6;m++)recipes.push(''+h+v+p+m);
  assert.equal(recipes.length,1080);assert(recipes.every(validLook));
  for(const value of [null,undefined,1234,{},[], '123','12345','6666','0050','<svg>'])assert(!validLook(value));
  assert.deepEqual(appearance({look:'bad',crewSeat:20,role:'parasite'}),{look:'0000'});
  const crew=Array.from({length:15},()=>({}));ensureSeats(crew);
  assert.equal(new Set(crew.map(p=>p.crewSeat)).size,15);
  crew.splice(3,1);const original=crew.map(p=>p.crewSeat);crew.push({});ensureSeats(crew);
  assert.deepEqual(crew.slice(0,-1).map(p=>p.crewSeat),original);assert.equal(crew.at(-1).crewSeat,3);
  console.log('PASS 1080 recipes, malformed values, stable and reusable seats');
  const data=await fs.mkdtemp(path.join(os.tmpdir(),'parasite-suits-'));
  const port=await freePort(),url='http://127.0.0.1:'+port;
  let server,browser;const sockets=[],errors=[];
  async function start(){
    server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:String(port),PARASITE_DATA_DIR:data,PARASITE_WORKERS:'1'},stdio:['ignore','ignore','pipe']});
    server.stderr.on('data',d=>process.stderr.write(d));
    for(let i=0;i<100;i++){try{if((await fetch(url)).ok)return;}catch{}await sleep(100);}
    throw Error('Server did not start');
  }
  async function stop(){if(!server||server.exitCode!==null)return;const exited=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await exited;}
  async function connect(){const socket=io(url,{transports:['websocket'],reconnection:false});sockets.push(socket);if(!socket.connected)await once(socket,'connect');return socket;}
  try{
    await start();browser=await chromium.launch();
    const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      if(!sessionStorage.getItem('suit-test-initialized')){
        localStorage.setItem('parasite_suit','bad');sessionStorage.setItem('suit-test-initialized','1');
      }
    });
    await page.goto(url);await page.waitForFunction(()=>typeof window.crewSprite==='function');
    assert(await page.evaluate(()=>Suits.look==='0000'));
    const art=await page.evaluate(recipes=>{
      const seen=new Set();
      for(const r of recipes){
        const markup=Suits.draw('#65f1da',r,3);
        if(!markup.includes('viewBox="0 0 40 50"')||!markup.includes('shape-rendering="crispEdges"')||markup.includes('NaN')||markup.includes('undefined'))return {bad:r};
        if(markup!==Suits.draw('#65f1da',r,3))return {bad:r};
        seen.add(markup);
      }
      return {unique:seen.size};
    },recipes);
    assert.deepEqual(art,{unique:1080});
    await page.click('.locker-launch');await page.waitForSelector('#suit-locker[open]');
    const setRecipe=async r=>{for(let i=0;i<4;i++)await page.selectOption('#suit-locker [data-slot="'+i+'"]',r[i]);};
    await setRecipe('5545');
    await page.click('#store-kit');await page.click('#reset-kit');
    await page.click('#recall-kit');assert.equal(await page.inputValue('[data-slot="0"]'),'5');
    for(const direction of ['left','back','right','front']){
      await page.click('[data-view="'+direction+'"]');
      const visibility=await page.evaluate(()=>{
        const svg=document.querySelector('.turntable > .flight-suit');
        return ['front','side','back'].filter(dir=>getComputedStyle(svg.querySelector('.helmet-'+dir)).display!=='none');
      });
      assert.deepEqual(visibility,[['left','right'].includes(direction)?'side':direction]);
    }
    const out=process.env.SUIT_SHEET_DIR;
    if(out){await fs.mkdir(out,{recursive:true});await page.screenshot({path:path.join(out,'locker-desktop.png')});}
    for(const light of ['alarm','dark','normal']){
      await page.selectOption('#suit-light',light);
      assert.equal(await page.locator('.turntable').getAttribute('data-light'),light);
      if(out&&light!=='normal')await page.screenshot({path:path.join(out,'locker-'+light+'.png')});
    }
    await page.click('#suit-walk');
    assert.equal(await page.locator('#suit-walk').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.turntable .suit-upper').first().evaluate(e=>getComputedStyle(e).animationName),'none');
    await page.click('#suit-walk');
    for(const [width,height] of [[390,844],[360,800],[844,390],[1024,768],[1920,1080]]){
      await page.setViewportSize({width,height});
      assert(await page.evaluate(()=>{const d=document.querySelector('#suit-locker');return d.scrollWidth<=d.clientWidth+2&&d.getBoundingClientRect().right<=innerWidth+1;}));
      if(out)await page.screenshot({path:path.join(out,'locker-'+width+'x'+height+'.png')});
    }
    await page.click('#suit-locker button[value="cancel"]');assert.equal(await page.evaluate(()=>Suits.look),'0000');
    await page.setViewportSize({width:1440,height:900});await page.click('.locker-launch');await setRecipe('5545');
    await page.click('#suit-locker button[value="save"]');assert.equal(await page.evaluate(()=>Suits.look),'5545');
    await page.reload();await page.waitForFunction(()=>typeof window.crewSprite==='function');
    assert.equal(await page.evaluate(()=>Suits.look),'5545');
    // Keep an actual screenshot sheet of public artwork in all directions/crew colors.
    if(out){
      await page.evaluate(()=>{
        const sheet=document.createElement('section');sheet.id='suit-test-sheet';
        sheet.style.cssText='position:fixed;inset:0;z-index:99999;background:#111c29;display:grid;grid-template-columns:repeat(6,1fr);gap:8px;padding:12px;overflow:auto';
        const add=(recipe,dir,color,seat,label)=>{
          const cell=document.createElement('div');cell.dataset.facing=dir==='left'||dir==='right'?'side':dir;cell.classList.toggle('faces-left',dir==='left');
          cell.style.cssText='display:grid;justify-items:center;align-content:center;border:1px solid #53697c;color:#fff;font:14px monospace';
          cell.innerHTML=Suits.draw(color,recipe,seat);
          cell.querySelector('svg').style.cssText='height:86px;width:70px';
          const note=document.createElement('span');note.textContent=label;cell.append(note);sheet.append(cell);
        };
        for(let i=0;i<6;i++)for(const d of ['front','left','back','right'])add(''+i+i+(i%5)+i,d,playerColor(i),i,i+' '+d);
        for(let i=0;i<15;i++)add('0000','front',playerColor(i),i,'Crew '+(i+1));
        document.body.append(sheet);
      });
      await page.locator('#suit-test-sheet').screenshot({path:path.join(out,'characters.png')});
      await page.locator('#suit-test-sheet').evaluate(e=>e.style.filter='grayscale(1)');
      await page.locator('#suit-test-sheet').screenshot({path:path.join(out,'characters-grayscale.png')});
      await page.locator('#suit-test-sheet').evaluate(e=>e.remove());
    }
    await page.click('#screen-landing .btn-primary');await page.fill('#create-name','Locker pilot');await page.click('#btn-create-room');await page.waitForSelector('#screen-lobby.active');
    const host=await page.evaluate(()=>({roomId:G.roomId,playerId:G.playerId}));
    const peer=await connect(),joined=once(peer,'room_joined');
    peer.emit('join_room',{roomId:host.roomId,playerName:'Second pilot',look:'1234'});
    const joinedData=await joined;
    const second={roomId:host.roomId,playerId:joinedData.playerId};
    assert.equal(joinedData.players.find(p=>p.id===host.playerId).look,'5545');
    assert.equal(joinedData.players.find(p=>p.id===second.playerId).crewSeat,1);
    assert(joinedData.players.every(p=>!('role' in p)&&!('variant' in p)));
    assert.equal((await emit(peer,'assembly_suit',{...host,look:'0000'})).ok,false);
    assert.equal((await emit(peer,'assembly_suit',{...second,look:'6666'})).ok,false);
    assert.equal((await emit(peer,'assembly_suit',{...second,look:'0000',expectedLook:'1111'})).ok,false);
    await page.click('#lobby-suit');await setRecipe('1032');await page.click('#suit-locker button[value="save"]');
    await page.waitForSelector('#suit-locker',{state:'hidden'});
    assert.equal(await page.evaluate(()=>G.players.find(p=>p.id===G.playerId).look),'1032');
    const third=await connect(),thirdJoin=once(third,'room_joined');
    third.emit('join_room',{roomId:host.roomId,playerName:'Third pilot',look:'1234'});
    const thirdData=await thirdJoin;
    const thirdId=thirdData.playerId;
    assert.equal(thirdData.players.find(p=>p.id===thirdId).look,'1234');
    assert.equal(thirdData.players.find(p=>p.id===thirdId).crewSeat,2);
    const departed=once(peer,'player_left');
    await page.evaluate(()=>socket.emit('leave_room',{}));
    const remaining=await departed;
    assert.equal(remaining.players.find(p=>p.id===second.playerId).crewSeat,1);
    assert.equal(remaining.players.find(p=>p.id===thirdId).crewSeat,2);
    const roster=once(peer,'crew_readiness');
    const applied=await emit(peer,'assembly_suit',{...second,look:'1235',expectedLook:'1234'});
    assert.equal(applied.ok,true);assert.equal((await roster).players.find(p=>p.id===second.playerId).look,'1235');
    assert.deepEqual(errors,[]);
    // Kill the isolated server directly after the durable acknowledgement.
    await page.close();peer.disconnect();third.disconnect();await stop();await start();
    const restored=await connect(),reply=once(restored,'reconnect_success');
    restored.emit('attempt_reconnect',second);
    const saved=await reply;
    assert.equal(saved.players.find(p=>p.id===second.playerId).look,'1235');
    assert.equal(saved.players.find(p=>p.id===second.playerId).crewSeat,1);
    console.log('PASS deterministic artwork, locker presets/directions/responsive views, authorization, roster, durable reconnect');
  }finally{for(const socket of sockets)socket.disconnect();await browser?.close();await stop();await fs.rm(data,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
