const assert=require('node:assert/strict');
const {io}=require('socket.io-client');
const {P,pause,event,walk,travel}=require('./scripts/spatial-test-helpers');
const url=process.env.TEST_SERVER_URL||'http://127.0.0.1:3000';
async function exercise(mapId){
  const crew=[];
  let roomId;
  try{
    for(let i=0;i<8;i++){
      const socket=io(url,{transports:['websocket']});
      const p={socket,room:'Lab'};crew.push(p);
      const ack=event(socket,i?'room_joined':'room_created');
      socket.emit(i?'join_room':'create_room',i?{roomId,playerName:'Pilot'+i}:
        {playerName:'Pilot0',settings:{mapId,maxPlayers:8,taskCount:8,parasiteCount:2}});
      const joined=await ack;
      roomId=roomId||joined.roomId;p.playerId=joined.playerId;
      p.send=(name,payload)=>socket.emit(name,{roomId,playerId:p.playerId,...payload});
      p.walk=point=>walk(socket,roomId,p.playerId,p.room,point);
    }
    const readiness=event(crew[1].socket,'crew_readiness');
    crew[0].send('set_ready',{ready:true});
    const roster=(await readiness).players;
    assert.deepEqual(roster.filter(p=>p.ready).map(p=>p.id),[crew[0].playerId]);
    const roles=crew.map(p=>event(p.socket,'role_assigned').then(d=>Object.assign(p,d)));
    const live=crew.map(p=>event(p.socket,'phase_changed',d=>d.phase==='gameplay'));
    crew[0].send('start_game');await Promise.all(roles);
    const snapshots=await Promise.all(live);
    for(const [index,snapshot] of snapshots.entries()){
      const authorized=crew[index].role==='parasite'&&mapId==='outpost_ring';
      assert.equal(snapshot.map.vents.length,authorized?2:0);
    }
    await pause(150);
    const humans=crew.filter(p=>p.role==='human');
    const attacker=crew.find(p=>p.role==='parasite');
    const [a,b]=humans,scene=P.layout('Lab',mapId);
    await Promise.all([a.walk(P.actionPoint(scene,'fix')),b.walk(P.actionPoint(scene,'fix')),attacker.walk(P.actionPoint(scene,'sabotage'))]);
    const lights=event(a.socket,'sabotage_triggered');attacker.send('trigger_sabotage',{sabotageType:'lights'});await lights;
    const signal=event(b.socket,'clue_event',d=>d.type==='beacon');
    a.send('signal_station',{alarm:'lights'});
    assert.match((await signal).text,/requested help at Lab/);
    const duplicate=event(a.socket,'error',e=>e.message==='Station already signalled');
    a.send('signal_station',{alarm:'lights'});await duplicate;
    const complete=[a,b].map(p=>event(p.socket,'fix_completed'));
    const assisted=event(a.socket,'fix_progress_update',d=>d.assisted);
    for(const p of [a,b])p.send('fix_sabotage',{sabotageType:'lights'});
    const tick=await assisted;
    assert.equal(tick.rate,1.5);
    assert.ok(tick.required>0);
    await Promise.all(complete);
    console.log('PASS',mapId,'cooperative repair acknowledges both operators');
    const tech=humans.find(p=>p.tasks.some(t=>t.transfer));
    if(!tech)return false;
    const submit=async(task,result)=>{
      await travel(tech,roomId,task.room,mapId);
      await tech.walk(P.taskPoint(P.layout(task.room,mapId),task));
      const data={taskId:task.id};
      const ack=event(tech.socket,'task_started');
      tech.send('start_task',data);Object.assign(data,await require('./tests/orders.cjs').solution(await ack));
      const done=event(tech.socket,result),update=event(tech.socket,'tasks_updated');
      tech.send('submit_task_early',data);await done;
      return update;
    };
    const scan=tech.tasks.find(t=>t.transfer);
    const step=await submit(scan,'sample_ready');
    assert.equal(step.completedTasks.length,0);
    const sample=step.tasks.find(t=>t.stage===2);
    assert(sample&&sample.id!==scan.id&&sample.room==='Lab');
    const delivery=await submit(sample,'task_completed');
    assert.deepEqual(delivery.completedTasks,[sample.id]);
    console.log('PASS',mapId,'MedBay scan, travel and one Lab credit');
    return true;
  }finally{crew.forEach(p=>p.socket.disconnect())}
}
async function run(id){
  // The randomized roster may have no sample assignment.
  for(let i=0;i<3;i++)if(await exercise(id))return;
  throw Error('No scan allocated in three rounds');
}
Promise.all(['station_core','outpost_ring'].map(run)).catch(e=>{console.error(e);process.exitCode=1});
