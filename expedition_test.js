const test=require('node:test');
const assert=require('node:assert/strict');
const GameState=require('./server/core/GameState');
const Sabotage=require('./server/systems/SabotageSystem');
const {MAPS,ROOMS,TASKS}=require('./server/utils/Constants');
const P=require('./public/js/room-paths');

function reachable(graph,start,blocked){
  const seen=new Set();
  if(!blocked.has(start))seen.add(start);
  for(const node of seen)for(const next of graph[node])if(!blocked.has(next))seen.add(next);
  return seen;
}
test('door failure leaves a living repair route on both maps even for one stranded engineer',()=>{
  const orig=Math.random;
  try{
    for(const map of Object.values(MAPS))for(const room of ROOMS)for(const r of [.01,.43,.85]){
      Math.random=()=>r;
      const game=new GameState();game.initializeRoom('DOCK');
      game.setPlayerRoles('DOCK',[{playerId:'pilot',role:'human'},{playerId:'red',role:'parasite'}]);
      game.updatePlayerRoom('DOCK','pilot',room);
      const state=game.getState('DOCK');
      new Sabotage().triggerSabotage('DOCK','doors',game,{to:()=>({emit(){}})},map);
      const locked=new Set(ROOMS.filter(name=>state.doors[name]));
      assert(locked.size>0);
      assert(reachable(map.adjacency,room,locked).has('Security'),room+' cannot reach controls');
    }
  }finally{Math.random=orig}
});
test('independent plans have usable stations, hatches and distinct berths',()=>{
  for(const room of ROOMS){
    const base=P.layout(room),ring=P.layout(room,'outpost_ring');
    assert(ring.equipment.some(({x,w},i)=>x!==1200-base.equipment[i]?.x-w),'mirrored '+room);
    for(const scene of [base,ring]){
      const berths=Object.values(P.spawnPositions(scene,Array.from({length:15},(_,i)=>i)));
      assert.equal(new Set(berths.map(p=>JSON.stringify(p))).size,15);
      const points=TASKS.filter(t=>t.room===room).map(t=>P.taskPoint(scene,t));
      for(const to of MAPS[scene.mapId].adjacency[room]){
        const dest=P.exitLanding(scene,to);
        assert(P.inReach(scene,dest,P.actionPoint(scene,'exit',to),'exit'));
        points.push(dest);
      }
      for(const point of points){
        assert(P.pointValid(scene,point));
        const route=P.route(scene,berths[0],point);
        assert(P.distance(point,route.at(-1))<.1);
      }
    }
  }
});
test('diagonal contact slides along a wall instead of stopping',()=>{
  const m=P.steer(P.layout('Lab'),{x:48,y:300},{x:-1,y:1});
  assert.equal(m.to.x,48);
  assert(m.to.y>336);
  assert(P.length(m.path)<=64.801);
});

const ops=require('./server/Operations');
test('passages expire, stale controls cannot turn a new trip, and return is one-way',()=>{
  const move={duration:3000,endsAt:5000,passageId:'trip',pad:-1};
  assert(!ops.steer(move,{passageId:'old',action:'return'},2800));
  assert(ops.steer(move,{passageId:'trip',action:'north'},2900));
  assert(move.charged);
  assert(ops.steer(move,{passageId:'trip',action:'return'},3300));
  assert(!ops.steer(move,{passageId:'trip',action:'south'},3600));
  assert.equal(ops.cabin(JSON.parse(JSON.stringify(move)),5000).x,0);
  assert(!ops.steer(move,{passageId:'trip',action:'return'},5000));
});
test('cooperation only accelerates future work, reactor wins at the exact deadline',()=>{
  for(const delta of [-1,0,1]){
    const r={work:0,last:0,rate:1,required:4000};
    assert.equal(ops.advanceRepair(r,1000,1,3000).percent,25);
    assert.equal(ops.advanceRepair(r,3000,1,3000+delta).complete,delta===1);
  }
  const solo={work:0,last:0,rate:1,required:4000};
  assert(!ops.advanceRepair(solo,3999,0,9000).complete);
  assert(ops.advanceRepair(solo,4000,0,9000).complete);
});
test('a collected sample is still one unpaid task and survives reassignment',()=>{
  const task={id:'a',minigame:'scan',room:'MedBay',transfer:true};
  assert(ops.collectSample(task,[task]));
  assert.equal(task.room,'Lab');assert.notEqual(task.id,'a');
  assert(!ops.collectSample(task,[task]));
  const state={tasks:{h:[]}};
  const Tasks=require('./server/systems/TaskSystem');
  new Tasks().assignTaskToHuman('DOCK','h',task,'old',state);
  assert.equal(state.tasks.h[0].stage,2);
});
