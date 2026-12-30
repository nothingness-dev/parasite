const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const assert = require('node:assert/strict');
const { MAPS, ROOMS, TASKS } = require('./server/utils/Constants');
const { mkdirSync } = require('node:fs');
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000';
const dir = process.env.UI_SCREENSHOT_DIR;
if (dir) mkdirSync(dir,{recursive:true});

(async()=>{
  const browser=await chromium.launch();
  const peers=[];
  const errors=[];
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(6500);
    const shot=async name=>{
      if(!dir)return;
      await page.waitForTimeout(380);
      await page.screenshot({path:dir+'/'+name+'.png'});
    };
    await page.goto(url);
    await page.waitForFunction(()=>socket.connected);
    await page.click('.locker-launch');
    for(const [i,n] of [...'5243'].entries())await page.locator('#suit-locker select[data-slot]').nth(i).selectOption(n);
    await shot('suit-locker');
    await page.click('#suit-locker [value="save"]');
    await page.reload();
    await page.waitForFunction(()=>socket.connected);
    assert.equal(await page.evaluate(()=>Suits.look),'5243');
    await page.click('.locker-launch');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#suit-locker',{state:'hidden'});
    await page.click('#btn-audio-settings');
    await shot('settings');
    await page.locator('#audio-ch-ambient').fill('22');
    await page.locator('#audio-ch-equipment').fill('75');
    await page.keyboard.press('Escape');
    await page.click('#screen-landing .btn-primary');
    await page.fill('#create-name','Nova');
    await page.click('#btn-create-room');
    await page.waitForSelector('#screen-lobby.active');
    const roomId=await page.innerText('#lobby-room-code');
    for(const [i,look] of ['3142','9999',{},'1223'].entries()){
      const peer=io(url,{transports:['websocket']});
      peers.push(peer);
      const data=await new Promise((resolve,reject)=>{
        peer.once('room_joined',resolve);
        peer.once('error',reject);
        peer.emit('join_room',{playerName:'Atlas '+i,roomId,look});
      });
      assert.equal(data.players[0].look,'5243');
      assert.equal(data.players.at(-1).look,[0,3].includes(i)?look:'0000');
      assert(data.players.every(p=>!('role' in p || 'variant' in p)));
    }
    await page.reload();
    await page.waitForSelector('#screen-lobby.active');
    assert.deepEqual(await page.evaluate(()=>G.players.map(p=>p.look||'')),['5243','3142','0000','0000','1223']);
    assert.equal(await page.inputValue('#audio-ch-ambient'),'22');
    assert.equal(await page.inputValue('#audio-ch-equipment'),'75');
    await shot('boarding');
    console.log('PASS suit validation, public roster, lobby reconnect, keyboard cancel and mixer persistence');
    await page.click('#btn-exit-lobby');
    await page.waitForSelector('#screen-landing.active');
    await page.evaluate(()=>showScreen('screen-join'));
    await shot('join');
    await page.evaluate(()=>showScreen('screen-landing'));
    await page.evaluate(()=>{
      openMinigame({id:'wires',minigame:'wires'});
    });
    const source=page.locator('#left-col button').first();
    const destination=page.locator('#right-col [data-color="'+await source.getAttribute('data-color')+'"]');
    await source.dragTo(destination);
    assert.equal(await page.locator('.wire-connection').count(),1);
    await page.evaluate(()=>closeMinigame());
    console.log('PASS drag patch cable');
    await page.waitForTimeout(3650);
    for(const [id,spec] of Object.entries(MAPS)) {
      for(const room of ROOMS) {
        await page.evaluate(({room,id,spec,tasks})=>{
          RoomExplorer.close(false);
          const people=[{id:'self',name:'Nova',look:'5243'},{id:'other',name:'Atlas',look:'3142'}].map(p=>({...p,currentRoom:room,isAlive:true}));
          Object.assign(G,{playerId:'self',roomId:'FIXTUR',role:'human',variant:null,phase:'gameplay',
            isAlive:true,currentRoom:room,players:people,roomPlayers:{[room]:people},tasks,completedTasks:[],
            map:{id,...spec},visibleBodies:[],doors:{},isMoving:false,activeSabotage:null});
          showScreen('screen-game');
          renderStationMap();updateHUD();renderActionBar();updateTaskPanel();
          RoomExplorer.open();
        },{room,id,spec,tasks:TASKS.filter(t=>t.room===room)});
        await page.waitForSelector('.deck-illustration');
        assert.equal(await page.locator('.interior-person').count(),2);
        await shot(id+'-'+room);
        if(id==='station_core'&&room==='Lab'){
          await page.keyboard.press('t');
          await page.selectOption('.task-pin',{index:1});
          await page.keyboard.press('Escape');
          await page.waitForSelector('.flight-guide');
          assert.equal(await page.locator('.interior-object.guided').count(),1);
          await shot('pinned');
          await page.keyboard.press('t');
          await page.selectOption('.task-pin',{index:0});
          await page.keyboard.press('Escape');
          await page.waitForSelector('.flight-guide',{state:'hidden'});
        }
      }
      console.log('PASS six illustrated interiors on '+id);
    }
    for(const q of ['Low','Medium','High','Ultra','Auto']){
      await page.evaluate(q=>{
        const select=document.getElementById('render-tier');
        select.value=q;
        select.dispatchEvent(new Event('change'));
      },q);
      const [tier,canvas]=await page.evaluate(()=>[document.documentElement.dataset.quality,document.querySelectorAll('canvas.orbital-dust').length]);
      if(q!=='Auto')assert.equal(tier,q);
      assert.equal(canvas,q==='Low'?0:1);
      await shot('quality-'+q);
    }
    for(const type of ['reactor','comms','doors','lights',null]){
      await page.evaluate(type=>{G.activeSabotage=type?{type,name:type.toUpperCase()}:null;G.doors=type==='doors'?{Communications:true}:{};updateSabotageBanner();renderStationMap()},type);
      assert.equal(await page.getAttribute('#screen-game','data-emergency'),type||'');
      if(type)await shot('emergency-'+type);
      if(type==='comms'){
        await page.evaluate(()=>showFixProgress(58));
        await page.waitForSelector('#fix-progress');
        await shot('repair');
        await page.evaluate(()=>hideFixProgress());
      }
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>!document.querySelector('.orbital-dust'));
    await page.setViewportSize({width:390,height:844});
    await shot('room-mobile');
    await page.evaluate(()=>{
      RoomExplorer.close();
      renderGameOver({winner:'parasite',players:G.players,timeline:[{t:3,type:'task',text:'Lab ready'},{t:6,type:'meeting',text:'Called'}]});
    });
    await page.click('.event-review summary');
    await page.fill('.event-review input','1');
    assert.match(await page.innerText('.event-review output'),/Called/);
    await page.selectOption('.log-filter select','task');
    assert.match(await page.innerText('.event-review output'),/Lab ready/);
    assert.equal(await page.locator('.truth-timeline-item:not([hidden])').count(),1);
    await shot('breach-mobile');
    await page.route('**/art/*',route=>route.abort());
    await page.reload();
    await page.waitForSelector('#screen-landing.active');
    assert.match(await page.innerText('.logo-title'),/PARASITE/i);
    assert.deepEqual(errors,[]);
    console.log('PASS quality, emergency reset, reduced motion, timeline filter and asset fallback');
  } finally {
    for(const peer of peers)peer.disconnect();
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
