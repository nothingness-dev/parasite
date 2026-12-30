const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {MAPS,ROOMS,TASKS}=require('./server/utils/Constants');
const output=process.env.UI_SCREENSHOT_DIR;
if(output)require('node:fs').mkdirSync(output,{recursive:true});
(async()=>{
  const browser=await chromium.launch();
  try{
    for(const dpr of [1,1.25,1.5,2,3]){
      const page=await browser.newPage({viewport:{width:1200,height:600},deviceScaleFactor:dpr,reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(7500);
      const shot=async label=>{
        if(output&&dpr===1)await page.screenshot({path:output+'/'+label+'.png',animations:'disabled'});
      };
      await page.goto(process.env.TEST_SERVER_URL||'http://127.0.0.1:3000');
      await page.waitForFunction(()=>socket.connected);
      await page.locator('#screen-landing button',{hasText:'How to Play'}).click();
      await page.waitForSelector('#screen-how.active:not(.fade-out)');
      await page.locator('#screen-how button',{hasText:'Training bay'}).scrollIntoViewIfNeeded();
      await page.locator('#screen-how button',{hasText:'Training bay'}).click();
      await page.waitForSelector('#drill[open]');
      for(let i=0;i<3;i++)await page.keyboard.press('d');
      await page.keyboard.press('e');
      await shot('practice');
      for(const name of ['AUX','BUS','Open hatch','Signal for help','Report','I saw a body','Skip vote'])await page.locator('#drill').getByText(name,{exact:true}).click();
      assert.match(await page.innerText('#drill p'),/complete/);
      await page.keyboard.press('Escape');
      assert(!await page.evaluate(()=>G.roomId));
      for(const [id,spec] of Object.entries(MAPS))for(const room of ROOMS){
        await page.evaluate(({room,id,spec,tasks})=>{
          RoomExplorer.reset();
          const people=[{id:'pilot',name:'Nova',look:'5243',isAlive:true,currentRoom:room}];
          Object.assign(G,{playerId:'pilot',roomId:'FIXTUR',role:'human',phase:'gameplay',
            isAlive:true,currentRoom:room,players:people,roomPlayers:{[room]:people},tasks,completedTasks:[],
            map:{id,...spec},visibleBodies:[],doors:{},isMoving:false,activeSabotage:null});
          showScreen('screen-game');renderStationMap();updateHUD();renderActionBar();updateTaskPanel();RoomExplorer.open();
        },{room,id,spec,tasks:TASKS.filter(t=>t.room===room)});
        await page.waitForSelector('.rigid-insert');
        const ratios=await page.locator('.rigid-insert').evaluateAll(nodes=>nodes.map(node=>{
          const {a,b,c,d}=node.getScreenCTM();
          return Math.hypot(a,b)/Math.hypot(c,d);
        }));
        assert(ratios.length&&ratios.every(r=>Math.abs(r-1)<.001),id+' / '+room+' '+ratios);
        if(dpr!==1)continue;
        // A 1:1 inspection transform only for the overview. Normal shots use Pilot.
        await page.evaluate(()=>{
          document.querySelector('.interior-world').style.setProperty('transform','none','important');
        });
        await shot('plan-'+id+'-'+room);
        for(const target of ['machine','door']){
          await page.evaluate(target=>{
            const scene=RoomPaths.layout(G.currentRoom,G.map.id);
            const to=target==='door'?RoomPaths.exitLanding(scene,G.map.adjacency[G.currentRoom][0]):RoomPaths.taskPoint(scene,G.tasks[0]);
            document.querySelector('.interior-world').style.removeProperty('transform');
            G.roomPlayers[G.currentRoom][0].interior={room:G.currentRoom,to,path:[to],duration:0,startedAt:Date.now()};
            RoomExplorer.render();
          },target);
          await page.waitForTimeout(100);
          await shot(target+'-'+id+'-'+room);
        }
      }
      assert.deepEqual(errors,[]);
      console.log('PASS local drill and uniform instrument matrices in 12 decks at DPR',dpr);
      await page.close();
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
