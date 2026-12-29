(function (root) {
  const WORLD = {width:1392, height:696}, RADIUS = 14, cache = new Map();
  // The blueprint locates centers. Keep manufactured parts at native size.
  const scaleX=WORLD.width/1200,scaleY=WORLD.height/600;
  const anchor=({x,y})=>({x:Math.round(x*scaleX),y:Math.round(y*scaleY)});
  const specifications = {
    Lab: [['bench',180,134,250,82],['bench',710,134,250,82],['specimen',470,365,270,100],['cabinet',120,390,160,80]],
    Reactor: [['core',495,200,210,200],['console',170,130,190,80],['console',840,130,190,80],['battery',160,390,180,80],['battery',860,390,180,80]],
    Security: [['security',330,130,540,90],['rack',145,280,140,155],['rack',915,280,140,155],['console',480,410,240,70]],
    Storage: [['cargo',180,115,190,115],['cargo',520,110,160,100],['cargo',830,155,190,115],['cargo',250,365,210,110],['cargo',720,368,185,90]],
    MedBay: [['bed',185,135,220,95],['bed',795,135,220,95],['bed',185,370,220,95],['bed',795,370,220,95],['medical',535,265,130,90]],
    Communications: [['antenna',490,130,220,185],['console',155,360,240,95],['rack',870,350,155,125],['battery',130,115,160,80]]
  };
  // The perimeter station has a continuous east-west service lane. Indices
  // correspond to workstations, never to their coordinates on the core map.
  const perimeter = {
    Lab:[['bench',248,132,230,92],['bench',674,374,235,94],['specimen',676,104,276,116],['cabinet',214,350,170,112]],
    Reactor:[['core',365,132,204,204],['console',699,107,220,106],['console',120,405,190,88],['battery',644,365,164,92],['battery',872,365,164,92]],
    Security:[['security',392,134,438,108],['rack',200,135,125,166],['rack',860,305,125,162],['console',426,358,254,102]],
    Storage:[['cargo',196,112,182,108],['cargo',468,140,165,108],['cargo',854,112,154,124],['cargo',337,335,168,122],['cargo',697,345,210,112]],
    MedBay:[['bed',182,118,210,102],['bed',475,118,210,102],['bed',475,351,210,102],['bed',766,351,210,102],['medical',825,127,148,106]],
    Communications:[['antenna',733,138,196,196],['console',423,375,242,90],['rack',168,306,134,144],['battery',346,107,177,96]]
  };
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const lerp = (a,b,t) => ({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
  function layout(room, mapId='station_core') {
    const key=mapId+':'+room;
    if (!cache.has(key)) {
      const ring=mapId==='outpost_ring';
      const plan=(ring?perimeter:specifications)[room]||specifications.Lab;
      const equipment=plan.map(([kind,x,y,w,h])=>{
        const center=anchor({x:x+w/2,y:y+h/2});
        return {kind,x:2*Math.round((center.x-w/2)/2),y:2*Math.round((center.y-h/2)/2),w,h};
      });
      cache.set(key,{key,room,mapId,ring,bounds:{left:48,top:58,right:WORLD.width-48,bottom:WORLD.height-58},equipment});
    }
    return cache.get(key);
  }
  function rectangle(item,padding=RADIUS) {return {left:item.x-padding,top:item.y-padding,right:item.x+item.w+padding,bottom:item.y+item.h+padding};}
  const inside=(p,r)=>p.x>r.left&&p.x<r.right&&p.y>r.top&&p.y<r.bottom;
  function clampFloor(scene,p) {
    const b=scene.bounds,q={x:Math.max(b.left,Math.min(b.right,p.x)),y:Math.max(b.top,Math.min(b.bottom,p.y))};
    const left=q.x<(b.left+b.right)/2,top=q.y<(b.top+b.bottom)/2;
    const dx=left?q.x-b.left:b.right-q.x,dy=top?q.y-b.top:b.bottom-q.y;
    if(scene.ring&&dx<62&&dy<62){
      const d=Math.hypot(62-dx,62-dy);
      if(d>62){q.x+=(left?1:-1)*(62-dx)*(1-62/d);q.y+=(top?1:-1)*(62-dy)*(1-62/d);}
    }else if(!scene.ring&&dx+dy<34){const shift=(34-dx-dy)/2;q.x+=(left?1:-1)*shift;q.y+=(top?1:-1)*shift;}
    return q;
  }
  function pointValid(scene,p,padding=RADIUS) {
    const b=scene.bounds;
    return !!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom&&distance(p,clampFloor(scene,p))<1e-6&&!scene.equipment.some(e=>inside(p,rectangle(e,padding)));
  }
  function segmentClear(scene,a,b,padding=RADIUS) {
    if(!pointValid(scene,a,padding)||!pointValid(scene,b,padding))return false;
    return !scene.equipment.some(e=>{
      const r=rectangle(e,padding);let low=0,high=1;
      for(const [axis,min,max] of [['x',r.left,r.right],['y',r.top,r.bottom]]){
        const d=b[axis]-a[axis];
        if(Math.abs(d)<1e-9){if(a[axis]<=min||a[axis]>=max)return false;}
        else {let t1=(min-a[axis])/d,t2=(max-a[axis])/d;if(t1>t2)[t1,t2]=[t2,t1];low=Math.max(low,t1);high=Math.min(high,t2);if(low>=high)return false;}
      }
      return high>0&&low<1;
    });
  }
  function project(scene,p,padding=RADIUS) {
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error('Invalid destination');
    const clamp=q=>clampFloor(scene,q);
    const start=clamp(p);if(pointValid(scene,start,padding))return start;
    const candidates=[];
    for(const e of scene.equipment){const r=rectangle(e,padding+1);
      candidates.push(clamp({x:r.left,y:start.y}),clamp({x:r.right,y:start.y}),clamp({x:start.x,y:r.top}),clamp({x:start.x,y:r.bottom}));
      for(const x of [r.left,r.right])for(const y of [r.top,r.bottom])candidates.push(clamp({x,y}));
    }
    const best=candidates.filter(q=>pointValid(scene,q,padding)).sort((a,b)=>distance(a,start)-distance(b,start))[0];
    if(!best)throw new Error('No reachable floor');return best;
  }
  function length(path) {return path.slice(1).reduce((n,p,i)=>n+distance(path[i],p),0);}
  function destination(scene,point,tolerance=0) {
    if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return null;
    if(pointValid(scene,point))return {x:point.x,y:point.y};
    const nearest=project(scene,point);
    return distance(nearest,point)<=tolerance?nearest:null;
  }
  function route(scene,start,destination) {
    const from=project(scene,start),to=project(scene,destination);
    if(segmentClear(scene,from,to))return [from,to];
    const vertices=[from,to];
    for(const e of scene.equipment){const r=rectangle(e,RADIUS+22);for(const x of [r.left,r.right])for(const y of [r.top,r.bottom])if(pointValid(scene,{x,y}))vertices.push({x,y});}
    const costs=vertices.map(()=>Infinity),previous=[],done=new Set();costs[0]=0;
    for(let count=0;count<vertices.length;count++){
      let current=-1;for(let i=0;i<vertices.length;i++)if(!done.has(i)&&(current<0||costs[i]<costs[current]))current=i;
      if(current<0||!Number.isFinite(costs[current]))break;if(current===1)break;done.add(current);
      for(let next=0;next<vertices.length;next++)if(!done.has(next)&&segmentClear(scene,vertices[current],vertices[next])){
        const cost=costs[current]+distance(vertices[current],vertices[next]);if(cost<costs[next]){costs[next]=cost;previous[next]=current;}
      }
    }
    if(!Number.isFinite(costs[1]))throw new Error('No route to destination');
    const path=[];for(let n=1;n!==undefined;n=previous[n])path.unshift(vertices[n]);
    const smooth=[path[0]];
    for(let i=1;i<path.length-1;i++){
      const a=path[i-1],b=path[i],c=path[i+1],radius=Math.min(32,distance(a,b)/3,distance(b,c)/3);
      const entry=lerp(b,a,radius/distance(a,b)),exit=lerp(b,c,radius/distance(b,c)),curve=[entry];
      for(let k=1;k<=8;k++){const t=k/8;curve.push({x:(1-t)**2*entry.x+2*(1-t)*t*b.x+t*t*exit.x,y:(1-t)**2*entry.y+2*(1-t)*t*b.y+t*t*exit.y});}
      if(curve.every((p,j)=>!j||segmentClear(scene,curve[j-1],p))){smooth.push(...curve);}else smooth.push(b);
    }
    smooth.push(path.at(-1));return smooth;
  }
  function plan(scene,from,to,now=Date.now(),continuing=false) {
    const path=route(scene,from,to),leadIn=continuing?0:90,brake=110;
    return {path,to:path.at(-1),startedAt:now,duration:Math.max(140,length(path)/.36+(leadIn+brake)/2),leadIn,brake};
  }
  // A steering packet authorizes at most 180 ms of travel. Both peers use the
  // same sweep. Stopping or losing focus never leaves an unbounded velocity.
  function steer(scene,from,input,now=Date.now()){
    if(!Number.isFinite(input?.x)||!Number.isFinite(input?.y))throw new Error('Invalid direction');
    const mag=Math.hypot(input.x,input.y);
    const path=[from];
    if(mag>0){
      const dx=input.x/mag*3.6,dy=input.y/mag*3.6;
      let prev=from,lastX=0,lastY=0;
      for(let i=0;i<18;i++){
        let stepX=dx,stepY=dy;
        if(!segmentClear(scene,prev,{x:prev.x+dx,y:prev.y+dy})){
          if(dx&&segmentClear(scene,prev,{x:prev.x+dx,y:prev.y}))stepY=0;
          else if(dy&&segmentClear(scene,prev,{x:prev.x,y:prev.y+dy}))stepX=0;
          else {
            // Slide tangentially along 45-degree chamfers and rounded corner arcs.
            const projected=clampFloor(scene,{x:prev.x+dx,y:prev.y+dy});
            const sx=projected.x-prev.x,sy=projected.y-prev.y,sd=Math.hypot(sx,sy);
            if(sd>0.05&&sd<=3.601&&sx*dx+sy*dy>0&&segmentClear(scene,prev,projected)){stepX=sx;stepY=sy;}
            else break;
          }
        }
        if(i&&(Math.abs(lastX-stepX)>1e-3||Math.abs(lastY-stepY)>1e-3))path.push(prev);
        prev={x:prev.x+stepX,y:prev.y+stepY};
        lastX=stepX;lastY=stepY;
      }
      if(prev!==from)path.push(prev);
    }
    return {path,to:path.at(-1),startedAt:now,duration:length(path)/.36,leadIn:0,brake:0,steering:true};
  }
  function sample(motion,now=Date.now()) {
    if(!motion?.path?.length)return motion?.to||{x:WORLD.width/2,y:WORLD.height/2};
    const duration=motion.duration||1,elapsed=Math.max(0,Math.min(duration,now-motion.startedAt));
    const a=Math.min(motion.leadIn??90,duration*.3),b=Math.min(motion.brake??110,duration*.3),run=duration-(a+b)/2;
    const progress=elapsed<a?elapsed*elapsed/(2*a):elapsed>duration-b?run-(duration-elapsed)**2/(2*b):elapsed-a/2;
    const fraction=Math.max(0,Math.min(1,progress/run));
    let remaining=length(motion.path)*fraction;
    for(let i=1;i<motion.path.length;i++){const d=distance(motion.path[i-1],motion.path[i]);if(remaining<=d)return lerp(motion.path[i-1],motion.path[i],d?remaining/d:1);remaining-=d;}
    return motion.path.at(-1);
  }
  function spawnPositions(scene,ids) {
    const anchors=[
      {x:440,y:285},{x:760,y:285},{x:310,y:305},{x:890,y:310},{x:480,y:510},
      {x:720,y:510},{x:480,y:75},{x:720,y:75},{x:85,y:300},{x:1110,y:300},
      {x:260,y:75},{x:600,y:96},{x:950,y:75},{x:260,y:535},{x:950,y:535},
    ];
    return Object.fromEntries([...ids].sort().map((id,i)=>[id,project(scene,anchor(anchors[i%anchors.length]))]));
  }
  function approach(scene,from,target,gap=48) {
    const candidates=[];
    for(let i=0;i<16;i++){const a=i*Math.PI/8,p={x:target.x+Math.cos(a)*gap,y:target.y+Math.sin(a)*gap};if(pointValid(scene,p)&&segmentClear(scene,p,target,0)){try{const path=route(scene,from,p);candidates.push({p,length:length(path)});}catch{}}}
    if(!candidates.length)throw new Error('No space beside this player');return candidates.sort((a,b)=>a.length-b.length)[0].p;
  }
  const REACH={kill:78,protect:90,report:105,clean:90,task:100,fix:100,camera:100,inspect:100,meeting:95,vent:90,exit:85,sabotage:100};
  function taskPoint(scene,task={}) {
    const kind=task.minigame||task.type||task.id?.replace(/[^a-z].*$/,'');
    const indices={Lab:{wires:0,calibrate:1,delivery:2},Reactor:{memory:1,stabilize:0},Security:{code:0,encrypt:3},Storage:{reboot:0},MedBay:{scan:0,cleanse:4},Communications:{restore:0,reboot:0}};
    const item=scene.equipment[indices[scene.room]?.[kind]??0];
    return project(scene,{x:item.x+item.w/2,y:item.y+item.h+32});
  }
  function isBridge(mapId,from,to) {
    return mapId==='outpost_ring' && ((from==='Security' && to==='Communications') ||
      (to==='Security' && from==='Communications'));
  }
  function passage(mapId,from,to,alarm,bridgeOffline=false) {
    const bridge=isBridge(mapId,from,to);
    return {duration:bridge?5200:mapId==='outpost_ring'?3400:3000,
      blocked:bridge && (alarm==='lights' || alarm==='voltage_dip' || bridgeOffline===true),bridge};
  }
  function actionPoint(scene,action,targetRoom) {
    if(action==='meeting')return project(scene,{x:WORLD.width-120,y:80});
    if(action==='vent')return project(scene,{x:WORLD.width-120,y:WORLD.height-80});
    if(action==='exit'){
      if(scene.ring){
        if(isBridge(scene.mapId,scene.room,targetRoom))return {x:WORLD.width/2,y:65};
        const cycle=['Lab','Reactor','Security','Storage','MedBay','Communications'];
        const forward=cycle[(cycle.indexOf(scene.room)+1)%cycle.length]===targetRoom;
        return {x:forward?WORLD.width-65:65,y:WORLD.height/2};
      }
      const rooms=['Lab','Reactor','Security','Storage','MedBay','Communications'].filter(r=>r!==scene.room);
      const points=[{x:65,y:WORLD.height/2},{x:WORLD.width-65,y:WORLD.height/2},
        {x:500,y:65},{x:904,y:WORLD.height-65},{x:904,y:65}];
      return project(scene,points[Math.max(0,rooms.indexOf(targetRoom))]);
    }
    return taskPoint(scene,{minigame:action==='fix'&&scene.room==='Reactor'?'stabilize':action==='camera'?'code':null});
  }
  function inReach(scene,from,to,action) {
    return !!from&&!!to&&distance(from,to)<=(REACH[action]||90)&&segmentClear(scene,from,to,0);
  }
  function wallEdge(scene,point) {
    const {left,right,top,bottom}=scene.bounds;
    const clearance={left:point.x-left,right:right-point.x,top:point.y-top,bottom:bottom-point.y};
    return Object.keys(clearance).reduce((nearest,edge)=>clearance[edge]<clearance[nearest]?edge:nearest);
  }
  function exitLanding(scene,targetRoom) {
    const door=actionPoint(scene,'exit',targetRoom);
    const [dx,dy]={left:[1,0],right:[-1,0],top:[0,1],bottom:[0,-1]}[wallEdge(scene,door)];
    const floor=project(scene,{x:door.x+56*dx,y:door.y+56*dy});
    return inReach(scene,floor,door,'exit')?floor:door;
  }
  const api={passage,WORLD,RADIUS,REACH,layout,pointValid,segmentClear,project,destination,route,length,plan,steer,sample,spawnPositions,approach,distance,taskPoint,actionPoint,inReach,wallEdge,exitLanding};
  if(typeof module!=='undefined')module.exports=api;else root.RoomPaths=api;
})(typeof window==='undefined'?globalThis:window);
