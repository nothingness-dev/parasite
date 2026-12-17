const {chromium}=require('playwright');
const {io}=require('socket.io-client');
const mapId=process.env.PROFILE_MAP||'station_core';
const url=process.env.TEST_SERVER_URL||'http://127.0.0.1:3000';
(async()=>{
  const browser=await chromium.launch();
  try{
    for(const n of [4,8,15]){
      const peers=[];
      const p=await browser.newPage({viewport:{width:1366,height:768}});
      const c=await p.context().newCDPSession(p);
      await c.send('Performance.enable');
      let bytes=0,incoming=0,outgoing=0;
      p.on('websocket',s=>{s.on('framereceived',f=>{incoming++;bytes+=Buffer.byteLength(f.payload)});s.on('framesent',f=>{outgoing++;bytes+=Buffer.byteLength(f.payload)})});
      p.on('pageerror',e=>console.error(e.message));
      await p.goto(url);await p.click('#screen-landing .btn-primary');await p.fill('#create-name','Pulsar');
      await p.click('#btn-create-room');await p.waitForSelector('#screen-lobby.active');
      const roomId=await p.innerText('#lobby-room-code');
      await p.evaluate(mapId=>socket.emit('update_room_settings',{roomId:G.roomId,settings:{maxPlayers:15,mapId}}),mapId);
      await p.waitForFunction(mapId=>G.settings.maxPlayers===15&&G.settings.mapId===mapId,mapId);
      for(let i=1;i<n;i++){
        const s=io(url,{transports:['websocket']});peers.push(s);
        await new Promise((ok,no)=>{s.once('room_joined',d=>{s.pid=d.playerId;ok()});s.once('error',no);s.emit('join_room',{roomId,playerName:'Atlas '+i})});
      }
      await p.click('#btn-start-round');await p.waitForSelector('.map-key');
      await p.waitForFunction(n=>G.roomPlayers.Lab.length===n,n);
      await p.waitForTimeout(1000);
      const heap=async()=>{await c.send('HeapProfiler.collectGarbage');return (await c.send('Performance.getMetrics')).metrics.find(m=>m.name==='JSHeapUsedSize').value};
      const before=await heap();
      await p.evaluate(()=>{window.deltas=[];let last=performance.now();requestAnimationFrame(function f(t){if(t>last)deltas.push(t-last);last=t;window.anim=requestAnimationFrame(f)})});
      bytes=incoming=outgoing=0;
      const start=Date.now();
      let i=0;
      const pump=setInterval(()=>{i++;peers.forEach((s,j)=>s.emit('walk_in_room',{roomId,playerId:s.pid,room:'Lab',direction:{x:((Math.floor(i/8)+j)%2?1:-1),y:0},requestId:String(i)}))},120);
      for(const key of 'da'.repeat(15)){await p.keyboard.down(key);await p.waitForTimeout(900);await p.keyboard.up(key);await p.waitForTimeout(100)}
      clearInterval(pump);const dt=Date.now()-start;
      const metric=await p.evaluate(()=>{cancelAnimationFrame(anim);deltas.sort((a,b)=>a-b);return [deltas.length,deltas[Math.floor(deltas.length*.5)],deltas[Math.floor(deltas.length*.95)],deltas[Math.floor(deltas.length*.99)],document.querySelectorAll('*').length,deltas.filter(t=>t>50).length]});
      console.log(JSON.stringify({mapId,n,dt,metric,bytes,incoming,outgoing,before,after:await heap()}));
      peers.forEach(s=>s.disconnect());await p.close();
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
