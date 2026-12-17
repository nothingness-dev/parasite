const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {io}=require('socket.io-client');
const {P,pause,event,walk,travel}=require('./scripts/spatial-test-helpers');
const { MAPS, TASKS } = require("./server/utils/Constants");
const server=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,PORT:'3031',PARASITE_WORKERS:'1',PARASITE_DATA_DIR:require('node:path').join(require('node:os').tmpdir(),'parasite-spatial-test-'+process.pid)},windowsHide:true,stdio:'ignore'});
const sockets=[];
async function run(mapId){
  const players=[];let roomId;
  for(let i=0;i<8;i++){
    const socket=io('http://127.0.0.1:3031',{transports:['websocket']});sockets.push(socket);await event(socket,'connect');
    const joined=event(socket,i?'room_joined':'room_created');
    socket.emit(i?'join_room':'create_room',i?{roomId,playerName:'Spatial'+i}:{playerName:'Spatial0',settings:{mapId,maxPlayers:10,parasiteCount:2,taskCount:8,enableRoleVariants:true}});
    const data=await joined;roomId=data.roomId||roomId;players.push({socket,playerId:data.playerId,room:'Lab',alive:true});
  }
  const assignments=players.map(p=>event(p.socket,'role_assigned').then(data=>Object.assign(p,data)));
  const started=event(players[0].socket,'phase_changed',d=>d.phase==='gameplay');
  players[0].socket.emit('start_game',{roomId});await Promise.all(assignments);const phase=await started;await pause(100);
  assert(Object.values(phase.roomState.players).every(p=>!('role' in p)&&!('variant' in p)&&!('currentRoom' in p)&&!('interiorWalk' in p)),'Public gameplay roster must not reveal roles or remote positions');
  const scene=P.layout('Lab',mapId),positions=P.spawnPositions(scene,players.map(p=>p.playerId));players.forEach(p=>p.pos=positions[p.playerId]);
  const killer=players.find(p=>p.variant==='alpha'),janitor=players.find(p=>p.variant==='janitor'),medic=players.find(p=>p.variant==='medic'),engineer=players.find(p=>p.variant==='engineer'),detective=players.find(p=>p.variant==='detective'),victim=players.find(p=>p.role==='human'&&!p.variant);
  assert(killer&&janitor&&medic&&engineer&&detective&&victim,'Expected role variants in eight-player room');
  const emit=(p,name,data={})=>p.socket.emit(name,{roomId,playerId:p.playerId,...data});
  const reject=async(p,name,data={},pattern=/closer|interact|travell|current|busy|progress|finish/i)=>{const error=event(p.socket,'error');emit(p,name,data);assert.match((await error).message,pattern);};
  const move=async(p,point)=>{p.pos=await walk(p.socket,roomId,p.playerId,p.room,point);};
  const approach=async(p,target)=>move(p,P.approach(P.layout(p.room,mapId),p.pos,target.pos,44));
  await move(killer,{x:70,y:520});await move(victim,{x:1100,y:80});
  await reject(killer,'kill_player',{targetPlayerId:victim.playerId,position:victim.pos});
  const e=scene.equipment[0],a={x:e.x-15,y:e.y+20},b={x:e.x+20,y:e.y-15};
  await move(killer,a);await move(victim,b);assert(P.distance(a,b)<P.REACH.kill&&!P.segmentClear(scene,a,b,0));
  await reject(killer,'kill_player',{targetPlayerId:victim.playerId});
  await move(medic,{x:1080,y:520});await reject(medic,'medic_protect',{targetPlayerId:victim.playerId});
  await approach(medic,victim);let ack=event(medic.socket,'medic_protect_confirmed');emit(medic,'medic_protect',{targetPlayerId:victim.playerId});await ack;
  console.log('PASS',mapId,'rejects long-range/through-equipment attacks and remote protection; nearby protection succeeds');
  const worker=players.find(p=>p.role==='human'&&p.tasks.some(t=>t.room==='Lab'))||detective;
  const task=worker.tasks.find(t=>t.room==='Lab')||worker.tasks[0];
  await travel(worker,roomId,task.room,mapId);await move(worker,{x:1100,y:520});
  const failed=event(worker.socket,'task_start_failed');emit(worker,'start_task',{taskId:task.id});assert.match((await failed).message,/closer/);
  await move(worker,P.taskPoint(P.layout(worker.room,mapId),task));ack=event(worker.socket,'task_started');emit(worker,'start_task',{taskId:task.id});const proof=await require('./tests/orders.cjs').solution(await ack);
  let denied=event(worker.socket,'room_walk_rejected');emit(worker,'walk_in_room',{room:worker.room,point:{x:1000,y:500}});await denied;
  ack=event(worker.socket,'task_completed');emit(worker,'submit_task_early',{taskId:task.id,...proof});await ack;
  if(worker.room!=='Lab')await travel(worker,roomId,'Lab',mapId);
  await move(killer,{x:1100,y:520});await reject(killer,'trigger_sabotage',{sabotageType:'lights'});
  await move(killer,P.actionPoint(scene,'sabotage'));ack=event(killer.socket,'sabotage_triggered');emit(killer,'trigger_sabotage',{sabotageType:'lights'});await ack;
  await move(engineer,{x:1100,y:520});await reject(engineer,'fix_sabotage',{sabotageType:'lights'});
  await move(engineer,P.actionPoint(scene,'fix'));ack=event(engineer.socket,'fix_progress_start');emit(engineer,'fix_sabotage',{sabotageType:'lights'});await ack;
  denied=event(engineer.socket,'room_walk_rejected');emit(engineer,'walk_in_room',{room:'Lab',point:{x:1000,y:500}});await denied;
  ack=event(engineer.socket,'fix_completed');await ack;
  console.log('PASS',mapId,'task station range, task movement lock, repair room/station range and repair movement lock');
  await approach(janitor,victim);ack=event(janitor.socket,'kill_confirmed');emit(janitor,'kill_player',{targetPlayerId:victim.playerId});assert.equal((await ack).blocked,true);
  await approach(killer,victim);const death={...victim.pos};ack=event(killer.socket,'kill_confirmed');const bodyEvent=event(killer.socket,'bodies_update',d=>d.visibleBodies.some(b=>b.playerId===victim.playerId));emit(killer,'kill_player',{targetPlayerId:victim.playerId});await ack;victim.alive=false;
  const body=(await bodyEvent).visibleBodies.find(b=>b.playerId===victim.playerId);assert(P.distance(body.position,death)<1,'Body remains at the death location');
  await move(janitor,{x:1100,y:520});await reject(janitor,'clean_body',{bodyId:body.bodyId});await approach(janitor,{pos:death});ack=event(janitor.socket,'body_cleaned');emit(janitor,'clean_body',{bodyId:body.bodyId});await ack;
  await move(detective,{x:1100,y:520});await reject(detective,'inspect_room',{targetRoom:'Lab'});await move(detective,P.actionPoint(scene,'inspect'));ack=event(detective.socket,'inspect_room_result');emit(detective,'inspect_room',{targetRoom:'Lab'});await ack;
  await travel(detective,roomId,'Security',mapId);await move(detective,{x:65,y:520});await reject(detective,'use_camera',{targetRoom:'Lab'});await move(detective,P.actionPoint(P.layout('Security',mapId),'camera'));ack=event(detective.socket,'camera_result');emit(detective,'use_camera',{targetRoom:'Lab'});await ack;
  const caller=medic;await move(caller,{x:65,y:520});await reject(caller,'call_emergency');await move(caller,P.actionPoint(scene,'meeting'));ack=event(caller.socket,'meeting_started');emit(caller,'call_emergency');await ack;
  await reject(killer,'kill_player',{targetPlayerId:medic.playerId},/now/);
  console.log('PASS',mapId,'nearby shield/kill, real death position, nearby cleanup, local inspection, camera console and emergency panel; attacks blocked in meetings');
}
async function reportRound(mapId){
  const players=[];let roomId;
  for(let i=0;i<4;i++){
    const socket=io('http://127.0.0.1:3031',{transports:['websocket']});sockets.push(socket);await event(socket,'connect');
    const joined=event(socket,i?'room_joined':'room_created');socket.emit(i?'join_room':'create_room',i?{roomId,playerName:'Reporter'+i}:{playerName:'Reporter0',settings:{mapId,enableRoleVariants:false}});
    const data=await joined;roomId=data.roomId||roomId;players.push({socket,playerId:data.playerId});
  }
  const roles=players.map(p=>event(p.socket,'role_assigned').then(d=>Object.assign(p,d))),started=event(players[0].socket,'phase_changed',d=>d.phase==='gameplay');
  players[0].socket.emit('start_game',{roomId});await Promise.all(roles);await started;
  const scene=P.layout('Lab',mapId),positions=P.spawnPositions(scene,players.map(p=>p.playerId));players.forEach(p=>p.pos=positions[p.playerId]);
  const killer=players.find(p=>p.role==='parasite'),[victim,reporter,repairer]=players.filter(p=>p.role==='human');
  const emit=(p,name,data={})=>p.socket.emit(name,{roomId,playerId:p.playerId,...data});
  const move=async(p,point)=>p.pos=await walk(p.socket,roomId,p.playerId,'Lab',point);
  await move(killer,P.approach(scene,killer.pos,victim.pos,44));let ack=event(killer.socket,'bodies_update',d=>d.visibleBodies.some(b=>b.playerId===victim.playerId));emit(killer,'kill_player',{targetPlayerId:victim.playerId});const body=(await ack).visibleBodies.find(b=>b.playerId===victim.playerId);
  await move(reporter,{x:1100,y:520});ack=event(reporter.socket,'error');emit(reporter,'report_body',{bodyId:body.bodyId});assert.match((await ack).message,/closer/);
  await move(reporter,P.approach(scene,reporter.pos,body.position,44));
  await move(killer,P.actionPoint(scene,'sabotage'));ack=event(killer.socket,'sabotage_triggered');emit(killer,'trigger_sabotage',{sabotageType:'lights'});await ack;
  await move(repairer,P.actionPoint(scene,'fix'));ack=event(repairer.socket,'fix_progress_start');emit(repairer,'fix_sabotage',{sabotageType:'lights'});await ack;
  const meeting=event(reporter.socket,'meeting_started'),cancelled=event(repairer.socket,'fix_progress_cancelled');
  emit(reporter,'report_body',{bodyId:body.bodyId});await meeting;await cancelled;
  ack=event(reporter.socket,'error');emit(reporter,'report_body',{bodyId:body.bodyId});assert.match((await ack).message,/Already reported/);
  let completed=false;repairer.socket.on('fix_completed',()=>completed=true);await pause(4300);assert.equal(completed,false,'Meeting cancellation cannot finish the repair later');
  console.log('PASS',mapId,'far report rejected, nearby report starts meeting, duplicate report rejected and active repair cancelled without delayed completion');
}
function checkRoomGeometry() {
  const ids = Array.from({ length: 15 }, (_, index) => String(index).padStart(2, "0"));
  let paths = 0;
  for (const [mapId, map] of Object.entries(MAPS)) {
    for (const room of map.rooms) {
      const scene = P.layout(room, mapId);
      const spawns = Object.values(P.spawnPositions(scene, ids));
      for (const [index, point] of spawns.entries()) {
        assert(P.pointValid(scene, point));
        assert(spawns.slice(0, index).every(other => P.distance(point, other) >= P.RADIUS * 2),
          `${mapId}/${room} has overlapping spawn positions`);
      }
      const targets = ["meeting", "fix", "vent", "camera", "sabotage", "inspect"]
        .map(action => P.actionPoint(scene, action));
      targets.push(...TASKS.filter(task => task.room === room).map(task => P.taskPoint(scene, task)));
      for (const next of map.adjacency[room]) {
        const door = P.actionPoint(scene, "exit", next);
        const landing = P.exitLanding(scene, next);
        assert(P.distance(door, landing) > 1 && P.inReach(scene, landing, door, "exit"));
        targets.push(door, landing);
      }
      targets.push({ x: 5, y: 5 }, { x: 1195, y: 5 }, { x: 5, y: 595 }, { x: 1195, y: 595 }, { x: 600, y: 300 });
      for (const spawnPoint of spawns) {
        for (const target of targets) {
          const motion = P.plan(scene, spawnPoint, target, 100);
          assert(motion.path.every((point, index) =>
            P.pointValid(scene, point) && (index === 0 || P.segmentClear(scene, motion.path[index - 1], point))));
          for (const fraction of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
            assert(P.pointValid(scene, P.sample(motion, 100 + motion.duration * fraction)));
          }
          paths++;
        }
      }
    }
  }
  console.log(`PASS ${paths} paths across both maps with distinct spawn points for the maximum crew`);
}

(async()=>{try{checkRoomGeometry();await Promise.all(['station_core','outpost_ring'].flatMap(map=>[run(map),reportRound(map)]));}finally{sockets.forEach(s=>s.disconnect());server.kill();}})().catch(error=>{console.error(error);process.exitCode=1;});
