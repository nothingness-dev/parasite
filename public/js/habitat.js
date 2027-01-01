// Static pixel layers are rasterized once per room, at two world units per texel.
window.Habitat = (() => {
  const palettes = {
    Lab:['#254251','#375667','#59f1d5','01','BIOLOGY'],
    Reactor:['#3b3340','#57444a','#ff9c49','02','FUSION'],
    Security:['#232f4b','#374965','#78c4ff','03','CONTROL'],
    Storage:['#3b393b','#534d48','#ffc26c','04','FREIGHT'],
    MedBay:['#345059','#516873','#a2fede','05','TRIAGE'],
    Communications:['#322f50','#49446c','#c69afa','06','RELAY']
  };
  const P=window.RoomPaths;
  const {width:W,height:H}=P.WORLD;
  const axes={top:[0,0,0],right:[W,0,1],bottom:[W,H,2],left:[0,H,3]};
  const snap=v=>2*Math.round(v/2);
  const DEFAULT_IDS=Array.from({length:15},(_,i)=>'p'+String(i).padStart(2,'0'));
  const overlapBox=(a,b,pad=0)=>a.x<b.x+b.w+pad&&a.x+a.w+pad>b.x&&a.y<b.y+b.h+pad&&a.y+a.h+pad>b.y;
  const segHitsBox=(s,b,pad=0)=>{
    const x1=Math.min(s.x1,s.x2),x2=Math.max(s.x1,s.x2);
    const y1=Math.min(s.y1,s.y2),y2=Math.max(s.y1,s.y2);
    return x1<b.x+b.w+pad&&x2>b.x-pad&&y1<b.y+b.h+pad&&y2>b.y-pad;
  };
  function mount(scene,p){
    const edge=P.wallEdge(scene,p);
    const anchor={top:{x:p.x,y:26},bottom:{x:p.x,y:H-26},left:{x:16,y:p.y},right:{x:W-16,y:p.y}}[edge];
    return {edge,anchor};
  }
  function portals(scene,links) {
    return links.map(name=>{
      const p=P.actionPoint(scene,'exit',name),{edge,anchor}=mount(scene,p);
      const u={top:p.x,right:p.y,bottom:W-p.x,left:H-p.y}[edge];
      return {name,edge,u,p,anchor};
    });
  }
  function doorClearX(x,w,gates,edge,pad=78){
    return !gates.some(g=>g.edge===edge&&x+w>g.p.x-pad&&x<g.p.x+pad);
  }
  function pickClearChannelX(preferred,eqIdx,yStart,yEnd,scene,gates,edge,width=16,minX=64,maxX=W-64){
    const blocked=(x)=>!doorClearX(x,width,gates,edge,74)||scene.equipment.some((o,j)=>
      j!==eqIdx&&segHitsBox({x1:x,y1:yStart,x2:x+width,y2:yEnd},o,4)
    );
    const base=snap(Math.max(minX,Math.min(maxX-width,preferred)));
    if(!blocked(base))return base;
    for(let off=8;off<=360;off+=8){
      for(const cand of [base-off,base+off]){
        if(cand>=minX&&cand+width<=maxX&&!blocked(cand))return snap(cand);
      }
    }
    return base;
  }
  // Compute single-source-of-truth geometry for conduits, grates, windows, labels & fixtures.
  function computeLayout(scene,links=[]){
    const gates=portals(scene,links);
    const topTrunkY=scene.ring?94:96;
    const botTrunkY=scene.ring?582:580;
    const trunkH=20;
    const trunks=[
      {id:'top',x:48,y:topTrunkY,w:W-96,h:trunkH},
      {id:'bottom',x:48,y:botTrunkY,w:W-96,h:trunkH}
    ];
    // Trunk-to-wall bulkhead risers strictly outside doorway breaks & equipment.
    const trunkRisers=[];
    for(const [edge,ty,wy] of [['top',topTrunkY,58],['bottom',botTrunkY+trunkH,H-58]]){
      for(const pref of [190,696,1160]){
        const rx=pickClearChannelX(pref,-1,Math.min(ty,wy),Math.max(ty,wy),scene,gates,edge,20,96,W-116);
        if(doorClearX(rx,20,gates,edge,78)&&!trunkRisers.some(r=>r.edge===edge&&Math.abs(r.x-rx)<140)){
          trunkRisers.push({edge,x:rx,y1:ty,y2:wy,w:20});
        }
      }
    }
    // Orthogonal service runs connecting every equipment piece flush into a trunk bus.
    const serviceRuns=[];
    scene.equipment.forEach((e,idx)=>{
      if(!['rack','battery','bench','bed','console','security','cabinet','medical','specimen'].includes(e.kind))return;
      if(scene.room==='Reactor'&&e.kind==='battery')return;
      const upper=e.y+e.h/2<H/2;
      const targetY=upper?topTrunkY+trunkH-2:botTrunkY+2;
      const startY=upper?e.y:e.y+e.h;
      const edge=upper?'top':'bottom';
      const pref=e.x+Math.round(e.w*0.74);
      const minX=Math.max(64,e.x+16),maxX=Math.min(W-64,e.x+e.w-16);
      const clearX=pickClearChannelX(pref,idx,Math.min(startY,targetY),Math.max(startY,targetY),scene,gates,edge,14,minX,maxX);
      const hitsOther=scene.equipment.some((o,j)=>j!==idx&&segHitsBox({x1:clearX,y1:startY,x2:clearX+14,y2:targetY},o,4));
      if(!hitsOther&&doorClearX(clearX,14,gates,edge,74)){
        serviceRuns.push({kind:e.kind,eqIdx:idx,segments:[{x1:clearX,y1:startY,x2:clearX,y2:targetY}],endTarget:upper?'topTrunk':'bottomTrunk'});
      }else{
        // Route laterally out past the equipment edge to a clear vertical corridor, then into the trunk.
        const sideDir=e.x+e.w/2<W/2?-1:1;
        const sideEdgeX=sideDir<0?e.x:e.x+e.w;
        const elbowX=pickClearChannelX(sideEdgeX+sideDir*28,idx,Math.min(e.y+e.h/2,targetY),Math.max(e.y+e.h/2,targetY),scene,gates,edge,14,68,W-82);
        const sideY=snap(e.y+e.h/2);
        serviceRuns.push({kind:e.kind,eqIdx:idx,segments:[{x1:sideEdgeX,y1:sideY,x2:elbowX,y2:sideY},{x1:elbowX,y1:sideY,x2:elbowX,y2:targetY}],endTarget:upper?'topTrunk':'bottomTrunk'});
      }
    });
    // Heavy orthogonal twin feed conduits linking core/antenna directly into top & bottom trunks.
    const feedPipes=[];
    const feedIdx=scene.equipment.findIndex(e=>e.kind==='core'||e.kind==='antenna');
    if(feedIdx>=0){
      const e=scene.equipment[feedIdx];
      const yTop=snap(e.y+Math.min(54,e.h*0.32));
      const yBot=snap(e.y+e.h-Math.min(54,e.h*0.32));
      for(const side of [-1,1]){
        const startX=side<0?e.x:e.x+e.w;
        const pref=startX+side*56;
        const elbowX=pickClearChannelX(pref,feedIdx,topTrunkY+trunkH,botTrunkY,scene,gates,side<0?'top':'bottom',12,68,W-80);
        feedPipes.push({
          eqIdx:feedIdx,side,
          segments:[
            {x1:startX,y1:yTop,x2:elbowX,y2:yTop},
            {x1:elbowX,y1:yTop,x2:elbowX,y2:topTrunkY+trunkH-2}
          ],
          endTarget:'topTrunk'
        });
        feedPipes.push({
          eqIdx:feedIdx,side,
          segments:[
            {x1:startX,y1:yBot,x2:elbowX,y2:yBot},
            {x1:elbowX,y1:yBot,x2:elbowX,y2:botTrunkY+2}
          ],
          endTarget:'bottomTrunk'
        });
      }
    }
    // Reactor battery copper manifold risers anchored into the bottom trunk + side bridge on twin banks.
    const batteryPipes=[];
    if(scene.room==='Reactor'){
      const bats=scene.equipment.map((e,idx)=>({e,idx})).filter(x=>x.e.kind==='battery');
      for(const {e,idx} of bats){
        const endY=e.y+e.h/2<H/2?topTrunkY+trunkH-2:botTrunkY+2;
        const startY=e.y+e.h/2<H/2?e.y:e.y+e.h;
        for(const frac of [0.22,0.5,0.78]){
          const bx=snap(e.x+e.w*frac);
          batteryPipes.push({eqIdx:idx,segments:[{x1:bx,y1:startY,x2:bx,y2:endY}],endTarget:e.y+e.h/2<H/2?'topTrunk':'bottomTrunk'});
        }
      }
      for(let i=0;i<bats.length;i++)for(let j=i+1;j<bats.length;j++){
        const a=bats[i].e,b=bats[j].e;
        if(Math.abs(a.y-b.y)<12&&Math.abs((b.x)-(a.x+a.w))<160){
          const left=a.x<b.x?a:b,right=a.x<b.x?b:a;
          const by=snap(left.y+left.h*0.5);
          if(!scene.equipment.some(o=>o!==left&&o!==right&&segHitsBox({x1:left.x+left.w,y1:by,x2:right.x,y2:by},o,2))){
            batteryPipes.push({eqIdx:bats[i].idx,segments:[{x1:left.x+left.w,y1:by,x2:right.x,y2:by}],endTarget:'battery'});
          }
        }
      }
    }
    // Wall-edge floor grates strictly outside top/bottom doorway thresholds.
    const grates=[];
    for(const edge of ['top','bottom']){
      const y=edge==='top'?66:H-86;
      const blocked=gates.filter(g=>g.edge===edge).map(g=>[g.p.x-78,g.p.x+78]);
      for(let x=78;x<=W-174;x+=104){
        const gw=92;
        if(blocked.some(([l,r])=>x+gw>l&&x<r))continue;
        grates.push({edge,x,y,w:gw,h:20});
      }
    }
    // Outer wall observation bays: glazed viewports in lab/medbay/comms/security, armored shutters in reactor/storage.
    const armored=scene.room==='Reactor'||scene.room==='Storage';
    const windows=[];
    for(const x of [68,W-156]){
      const edge=x<W/2?'left':'right';
      for(const y of [134,H-252]){
        if(scene.equipment.some(e=>x+94>e.x&&x-6<e.x+e.w&&y+130>e.y&&y-6<e.y+e.h))continue;
        if(gates.some(g=>g.edge===edge&&y+122>g.p.y-74&&y<g.p.y+74))continue;
        windows.push({x,y,w:88,h:122,mirror:x>W/2,kind:armored?'shutter':'viewport'});
      }
    }
    // Storage bay rail rows (computed early so labels stay strictly clear of rails).
    let storageRails=null;
    if(scene.room==='Storage'){
      const upperBottom=Math.max(...scene.equipment.filter(e=>e.y+e.h/2<H/2).map(e=>e.y+e.h));
      const lowerTop=Math.min(...scene.equipment.filter(e=>e.y+e.h/2>=H/2).map(e=>e.y));
      storageRails={top:snap(upperBottom+14),bot:snap(lowerTop-26)};
    }
    // Native 1392x696 clear floor slots for sector numbering labels (equipment-, door-, spawn-, pipe-, rail-free).
    const allPipes=[...serviceRuns,...feedPipes,...batteryPipes].flatMap(p=>p.segments);
    const laneLines=storageRails?[storageRails.top,storageRails.bot,H/2-60,H/2+48]:[H/2-60,H/2+48];
    const spawns=Object.values(P.spawnPositions(scene,DEFAULT_IDS));
    const findLabel=(w,h,taken)=>{
      const ys=storageRails
        ?[snap((storageRails.top+10+storageRails.bot-h)/2),348,324,360,124,548]
        :[324,358,308,368,248,412,124,548];
      for(const y of ys){
        for(let x=200;x<=W-200-w;x+=16){
          const box={x,y,w,h};
          if(scene.equipment.some(e=>overlapBox(box,e,14)))continue;
          if(spawns.some(p=>p.x+20>box.x&&p.x-20<box.x+box.w&&p.y+22>box.y&&p.y-22<box.y+box.h))continue;
          if(gates.some(g=>g.p.x+80>box.x&&g.p.x-80<box.x+box.w&&g.p.y+80>box.y&&g.p.y-80<box.y+box.h))continue;
          if(allPipes.some(s=>segHitsBox(s,box,12)))continue;
          if(laneLines.some(ly=>ly+10>box.y&&ly-2<box.y+box.h))continue;
          if(taken.some(t=>overlapBox(box,t,16)))continue;
          return box;
        }
      }
      // Fallback: ignore dashed traffic lines if no completely lane-free slot exists, still avoiding eq/spawns/doors/pipes.
      for(const y of ys){
        for(let x=200;x<=W-200-w;x+=16){
          const box={x,y,w,h};
          if(scene.equipment.some(e=>overlapBox(box,e,14)))continue;
          if(spawns.some(p=>p.x+20>box.x&&p.x-20<box.x+box.w&&p.y+22>box.y&&p.y-22<box.y+box.h))continue;
          if(gates.some(g=>g.p.x+80>box.x&&g.p.x-80<box.x+box.w&&g.p.y+80>box.y&&g.p.y-80<box.y+box.h))continue;
          if(allPipes.some(s=>segHitsBox(s,box,10)))continue;
          if(taken.some(t=>overlapBox(box,t,16)))continue;
          return box;
        }
      }
      return {x:200,y:124,w,h};
    };
    const mainLabel=findLabel(224,24,[]);
    const subLabel=findLabel(176,16,[mainLabel]);
    const ventPt=P.actionPoint(scene,'vent');
    const meetPt=P.actionPoint(scene,'meeting');
    const fixtures={
      vent:{x:snap(ventPt.x-28),y:snap(botTrunkY+trunkH),w:56,h:34,wallY:H-58},
      meeting:{x:snap(meetPt.x-28),y:62,w:56,h:32,wallY:58}
    };
    return {gates,trunks,trunkRisers,serviceRuns,feedPipes,batteryPipes,grates,windows,labels:{main:mainLabel,sub:subLabel},fixtures,storageRails};
  }
  function paint(scene,links){
    const canvas=document.createElement('canvas');
    canvas.width=W/2+192;canvas.height=H/2+192;canvas.className='habitat';
    canvas.setAttribute('aria-hidden','true');
    const c=canvas.getContext('2d');
    if(!c)return null;
    c.setTransform(.5,0,0,.5,96,96);
    const [base,face,accent,number,department]=palettes[scene.room];
    const info=computeLayout(scene,links);
    const gates=info.gates;
    const dark='#080f20',ink='#101c30',rim='#617994';
    let seed=Number(number)*137+(scene.ring?123:0);
    const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n)};
    function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(snap(x),snap(y),snap(w),snap(h))}
    function rawRect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
    // Integer stepped pixel line (zero anti-aliased strokes).
    function stepped(x,y,X,Y,thick,color){
      let x0=snap(x),y0=snap(y);const x1=snap(X),y1=snap(Y),t=Math.max(2,snap(thick));
      const dx=Math.abs(x1-x0),dy=Math.abs(y1-y0),sx=x0<x1?2:-2,sy=y0<y1?2:-2;
      let err=dx-dy;
      for(let i=0;i<900;i++){
        rawRect(x0-Math.floor(t/4)*2,y0-Math.floor(t/4)*2,t,t,color);
        if(x0===x1&&y0===y1)break;
        const e2=err*2;
        if(e2>-dy){err-=dy;x0+=sx}
        if(e2<dx){err+=dx;y0+=sy}
      }
    }
    function plate(x,y,w,h,color=face){
      rect(x,y,w,h,dark);rect(x+2,y+2,w-4,h-6,color);
      rect(x+2,y+2,w-4,2,'#ffffff29');rect(x+2,y+h-6,w-4,2,'#0005');
      rect(x+2,y+4,2,h-10,'#ffffff11');
    }
    function pin(x,y){rect(x,y,4,6,dark);rect(x,y+2,4,2,rim)}
    function grate(x,y,w,h){
      plate(x,y,w,h,ink);
      for(let i=6;i<w-6;i+=6)rect(x+i,y+6,2,h-14,'#586a7d');
    }
    function glow(x,y,r,color){
      const cx=snap(x),cy=snap(y);
      for(const [f,a] of [[1,'0b'],[0.72,'10'],[0.46,'14'],[0.24,'16']]){
        const hw=snap(r*f),hh=snap(r*f*0.86),cut=snap(Math.min(hw,hh)*0.32);
        rawRect(cx-hw+cut,cy-hh,(hw-cut)*2,hh*2,color+a);
        rawRect(cx-hw,cy-hh+cut,cut,(hh-cut)*2,color+a);
        rawRect(cx+hw-cut,cy-hh+cut,cut,(hh-cut)*2,color+a);
      }
    }
    // Crisp stepped pixel hazard stripes (no diagonal stroke).
    function stripes(x,y,w,h=10){
      rect(x,y,w,h,dark);
      for(let j=2;j<w-8;j+=14){
        for(let row=0;row<h-4;row+=2){
          const sx=x+j+h-6-row;
          if(sx>=x+2&&sx+4<=x+w-2)rawRect(snap(sx),snap(y+2+row),6,2,'#d69951');
        }
      }
    }
    function chevron(x,y,dir,color){
      for(let i=0;i<4;i++){
        rawRect(snap(x+i*2*dir),snap(y-10+i*2),4,4,color);
        rawRect(snap(x+i*2*dir),snap(y+6-i*2),4,4,color);
      }
      rawRect(snap(x+8*dir),snap(y-2),4,4,color);
    }
    function pipe(x,y,w,color,capL=false,capR=false){
      rect(x,y,w,14,dark);rect(x,y+2,w,8,color);rect(x,y+2,w,2,'#ffffff45');
      for(let j=16;j<w-16;j+=64){rect(x+j,y-2,8,16,ink);rect(x+j+2,y,4,10,rim)}
      if(capL){rect(x,y-2,8,18,dark);rect(x+2,y,4,14,rim);rawRect(snap(x+2),snap(y+4),4,2,dark)}
      if(capR){rect(x+w-8,y-2,8,18,dark);rect(x+w-6,y,4,14,rim);rawRect(snap(x+w-6),snap(y+4),4,2,dark)}
    }
    function conduitSeg(s,thick,bodyColor,hiColor){
      const x1=Math.min(s.x1,s.x2),x2=Math.max(s.x1,s.x2);
      const y1=Math.min(s.y1,s.y2),y2=Math.max(s.y1,s.y2);
      const horiz=y2-y1<=x2-x1;
      const half=snap(thick/2);
      if(horiz){
        rect(x1-half,y1-half,x2-x1+thick,thick,dark);
        rect(x1-half+2,y1-half+2,x2-x1+thick-4,thick-4,bodyColor);
        rect(x1-half+2,y1-half+2,x2-x1+thick-4,2,hiColor);
      }else{
        rect(x1-half,y1-half,thick,y2-y1+thick,dark);
        rect(x1-half+2,y1-half+2,thick-4,y2-y1+thick-4,bodyColor);
        rect(x1-half+2,y1-half+2,2,y2-y1+thick-4,hiColor);
      }
    }
    function flange(x,y,w=16,h=12){
      plate(x-w/2,y-h/2,w,h,rim);
      rawRect(snap(x-w/2+4),snap(y-2),4,4,ink);
      rawRect(snap(x+w/2-8),snap(y-2),4,4,ink);
    }
    function tile(x,y,w,h){
      const variant=random(7);
      plate(x,y,w,h,variant===1?face:base);
      rect(x+4,y+4,w-8,h-12,'#0209141f');
      if(variant===3)rect(x+6,y+6,w-12,4,'#0002');
      pin(x+6,y+6);pin(x+w-10,y+h-14);
      if(scene.room==='Security'||scene.room==='Storage'){
        rect(x+w-26,y+6,18,4,'#08142299');
        rect(x+w-24,y+6,6,2,face);
      }
      if(scene.room==='Reactor'&&variant%2===0){
        rect(x+12,y+h-16,w-24,4,'#0b0d1740');
      }
      if(scene.room==='MedBay')rect(x+8,y+h-10,18,2,'#96dfe766');
      if(scene.room==='Communications'&&variant===2){
        rect(x+10,y+10,w-20,2,'#c69afa24');
      }
      for(let i=0;i<4;i++){
        const a=x+random((w-16)/2)*2+6,b=y+random((h-16)/2)*2+6;
        rect(a,b,2+random(3)*2,2,i%2?'#00000014':'#ffffff09');
      }
    }
    function shineColor(i){return i%3?'#52669e':'#d0ebff'}
    const widths={Lab:96,Reactor:80,Storage:120,MedBay:96,Security:64,Communications:80};
    const tw=widths[scene.room],th=scene.room==='Storage'?60:72;
    const boundary=new Path2D(scene.ring?'M112 56H1280Q1348 56 1348 124V572Q1348 640 1280 640H112Q44 640 44 572V124Q44 56 112 56':'M80 54H1312L1348 90V606L1312 642H80L44 606V90Z');
    // Exterior orbital hull collar & structural truss skirt strictly outside the room walls.
    // Drawn BEFORE floor tiles and walls so deck, pipes, bulkheads and airlock shafts layer on top.
    rect(-84,-82,W+168,H+164,'#040a17');
    rect(-72,-70,W+144,H+140,'#091325');
    rect(-64,-62,W+128,H+124,'#0f1d33');
    for(let rx=-48;rx<W+48;rx+=64){
      rect(rx,-78,12,24,'#14243c');
      rect(rx+2,-76,8,4,'#273f5e');
      rect(rx,-86,4,8,'#0d192b');
      rect(rx,H+54,12,24,'#14243c');
      rect(rx+2,H+74,8,4,'#1c2f4a');
      rect(rx,H+78,4,8,'#0d192b');
    }
    for(let ry=-32;ry<H+32;ry+=64){
      rect(-80,ry,24,12,'#14243c');
      rect(-78,ry+2,4,8,'#273f5e');
      rect(-88,ry+4,8,4,'#0d192b');
      rect(W+56,ry,24,12,'#14243c');
      rect(W+76,ry+2,4,8,'#1c2f4a');
      rect(W+80,ry+4,8,4,'#0d192b');
    }
    rect(-96,-90,W+192,2,'#172840');
    rect(-96,H+88,W+192,2,'#172840');
    rect(-96,-90,2,H+180,'#172840');
    rect(W+94,-90,2,H+180,'#172840');
    for(const [bx,by] of [[-78,-76],[W+72,-76],[-78,H+70],[W+72,H+70]]){
      rect(bx,by,6,6,'#080f20');
      rect(bx+2,by+2,2,2,accent+'aa');
    }
    c.save();c.clip(boundary);
    for(let y=14;y<H;y+=th)for(let x=0;x<W;x+=tw)tile(x,y,tw,th);
    // Continuous east-west under-glass cable trunk buses anchored to both end walls.
    for(const t of info.trunks){
      rect(t.x,t.y,t.w,t.h,'#050d1c');
      for(let i=0;i<3;i++){
        rect(t.x,t.y+4+i*4,t.w,2,[rim,'#956340',accent+'b0'][i]);
      }
      for(let k=t.x+48;k<t.x+t.w-24;k+=72){
        rect(k,t.y+2,8,t.h-4,ink);rect(k,t.y+2,2,t.h-4,rim);
        rawRect(snap(k+2),snap(t.y+4),4,2,accent+'90');
      }
      rect(t.x,t.y,t.w,t.h,'#07132368');
      for(let gx=t.x+64;gx<t.x+t.w-40;gx+=180){
        for(let r=0;r<t.h-4;r+=2)rawRect(snap(gx+t.h-6-r),snap(t.y+2+r),4,2,'#c7ebff24');
      }
      // Wall bulkhead flanges terminating east & west trunk ends.
      flange(t.x+8,t.y+t.h/2,16,t.h+4);
      flange(t.x+t.w-8,t.y+t.h/2,16,t.h+4);
    }
    // Door-clear trunk-to-wall bulkhead risers.
    for(const r of info.trunkRisers){
      const y1=Math.min(r.y1,r.y2),y2=Math.max(r.y1,r.y2);
      rect(r.x,y1,r.w,y2-y1,dark);
      rect(r.x+4,y1,4,y2-y1,rim);
      rect(r.x+12,y1,4,y2-y1,accent+'aa');
      flange(r.x+r.w/2,r.y2,r.w+6,10);
    }
    // Recessed outer observation viewports (Lab/MedBay/Comms/Security) or armored shutters (Reactor/Storage).
    function viewport(win){
      c.save();c.translate(win.x,win.y);
      if(win.mirror){c.translate(win.w,0);c.scale(-1,1)}
      if(win.kind==='shutter'){
        plate(0,0,win.w,win.h,'#3a4654');
        plate(6,6,win.w-12,win.h-12,ink);
        for(let r=14;r<win.h-22;r+=12){
          rect(10,r,win.w-20,8,'#4e5a68');
          rect(12,r+2,win.w-24,2,'#ffffff20');
        }
        stripes(10,win.h-20,win.w-20,10);
        for(const col of [4,win.w-8])for(const row of [4,win.h-14])pin(col,row);
      }else{
        plate(0,0,win.w,win.h,'#425870');
        plate(4,4,win.w-8,win.h-10,ink);
        rect(10,10,68,96,'#060b1e');
        for(let i=0;i<30;i++)rawRect(10+2*random(33),10+2*random(46),2,2,shineColor(i));
        for(let i=0;i<17;i++){
          const edge=78-2*Math.floor(Math.sqrt(300-(16-i)**2));
          const start=10+i*4;
          rawRect(start,edge,4,106-edge,'#172a49');
          rawRect(start,edge,4,4,'#548bad');
          rawRect(start,edge,4,2,'#b7eef5');
          rawRect(start,edge+8+random(6)*2,4,6,'#283f60');
          rawRect(start,edge+24+random(7)*2,2,2,i%3?'#dda878':'#6aaac4');
        }
        for(const col of [4,80])for(const row of [4,108])pin(col,row);
        rect(22,110,44,2,accent);rect(26,114,36,2,'#06101b');
      }
      c.restore();
    }
    for(const win of info.windows)viewport(win);
    // Inlaid department emblems positioned clear of equipment.
    const marks={
      Lab:['10001','01110','00100','01110','10001','01110','00100'],
      Reactor:['00100','10101','01110','11011','01110','10101','00100'],
      Security:['00000','01110','10001','10101','10001','01110','00000'],
      Storage:['00100','01110','10101','11111','10001','11111','00000'],
      MedBay:['00000','00100','00100','11111','00100','00100','00000'],
      Communications:['00000','10101','10101','00100','01110','00100','01110']
    };
    for(const x of [238,W-268]){
      const markBox={x,y:H/2-22,w:30,h:42};
      if(scene.equipment.some(e=>overlapBox(markBox,e,8)))continue;
      for(let row=0;row<7;row++)for(let col=0;col<5;col++)
        if(marks[scene.room][row][col]==='1')rawRect(snap(x+col*6),snap(H/2-22+row*6),6,6,accent+'70');
    }
    // Painted traffic lanes with stepped pixel chevrons.
    for(const y of [H/2-60,H/2+48]){
      rect(48,y,W-96,6,ink);
      for(let x=58;x<W-50;x+=46)rect(x,y+2,34,2,accent+'88');
    }
    for(let i=0;i<3;i++){
      chevron(128+i*28,H/2-4,1,accent+'70');
      chevron(W-128-i*28,H/2-4,-1,accent+'70');
    }
    // Door-safe wall-edge drainage/air grates.
    for(const g of info.grates)grate(g.x,g.y,g.w,g.h);
    // Functional wear: doorway threshold scuff marks right inside each active door.
    for(const g of gates){
      const d=P.exitLanding(scene,g.name);
      const sx=snap((g.p.x+d.x)/2),sy=snap((g.p.y+d.y)/2);
      const side=g.edge==='left'||g.edge==='right';
      const sw=side?30:68,sh=side?68:30;
      rect(sx-sw/2,sy-sh/2,sw,sh,'#04091234');
      for(let i=0;i<5;i++){
        rawRect(snap(sx-sw/2+4+random(Math.max(2,(sw-12)/2))*2),snap(sy-sh/2+4+random(Math.max(2,(sh-12)/2))*2),6,2,'#00000028');
      }
    }
    // Native 1392x696 room-specific markings & floor stencils.
    if(scene.room==='Storage'&&info.storageRails){
      const {top:railTop,bot:railBot}=info.storageRails;
      for(const row of [railTop,railBot]){
        rect(120,row,W-240,10,ink);
        rect(120,row+2,W-240,4,rim);
        for(let x=132;x<W-132;x+=48)pin(x,row+2);
      }
      // Pallet skid / tire guide wear along east-west cargo aisle, kept faint behind text labels.
      const midY=snap((railTop+railBot+10)/2);
      for(const dy of [-10,6]){
        for(let x=160;x<W-180;x+=24){
          const skid={x,y:midY+dy,w:14,h:4};
          if(overlapBox(skid,info.labels.main,4)||overlapBox(skid,info.labels.sub,4))continue;
          rect(x,midY+dy,14,4,'#120e0b36');
        }
      }
      for(const y of [120,H-130]){
        if(!scene.equipment.some(e=>y+10>e.y&&y<e.y+e.h))stripes(160,y,W-320,8);
      }
    }
    if(scene.room==='Security'){
      const wall=scene.equipment.find(e=>e.kind==='security');
      if(wall){
        const cy=wall.y+wall.h+4;
        for(const frac of [0.28,0.72]){
          const sx=snap(wall.x+wall.w*frac);
          rect(sx-8,cy,16,6,accent);
          for(let n=-2;n<=2;n++)stepped(sx,cy+6,sx+n*18,cy+38,2,accent+'48');
        }
      }
    }
    if(scene.room==='MedBay'){
      for(const x of [420,972]){
        const crossBox={x:x-18,y:H/2-18,w:36,h:36};
        if(scene.equipment.some(e=>overlapBox(crossBox,e,8)))continue;
        rect(x-18,H/2-6,36,12,accent+'54');
        rect(x-6,H/2-18,12,36,accent+'54');
      }
    }
    if(scene.room==='Communications'){
      const waveY=H/2;
      const startX=info.labels.main.x<560?580:360;
      for(let x=startX;x<startX+240;x+=10){
        const h=4+2*Math.round(10*Math.abs(Math.sin(x*.029)*Math.cos(x*.113)));
        const bar={x,y:waveY-h,w:6,h:h*2};
        if(scene.equipment.some(e=>overlapBox(bar,e,6)))continue;
        if(overlapBox(bar,info.labels.main,6)||overlapBox(bar,info.labels.sub,6))continue;
        rawRect(x,waveY-h,4,h*2,accent+'66');
      }
    }
    if(scene.room==='Lab'){
      for(const e of scene.equipment.filter(item=>item.kind==='bench')){
        const y=e.y<H/2?e.y+e.h+6:e.y-24;
        plate(e.x+14,y,132,16,ink);
        for(let i=0;i<8;i++)rect(e.x+22+i*15,y+4,10,6,i===5?'#ff8b89':accent);
      }
    }
    if(scene.room==='MedBay'){
      for(const e of scene.equipment.filter(item=>item.kind==='bed')){
        const y=e.y+e.h+6;
        for(let i=0;i<16;i++)rect(e.x+10+12*i,y,8,6,i%4?'#64b5b3':'#d7fcec');
        rect(e.x+e.w-31,e.y-12,22,6,accent);
      }
    }
    // Non-overlapping sector floor numbering & tag (kept on fillText for blind-recognition tests).
    c.font='bold 24px monospace';c.fillStyle=accent+'7a';c.textBaseline='top';
    c.fillText(number+' / '+department,info.labels.main.x,info.labels.main.y);
    c.font='bold 12px monospace';c.fillStyle=accent+'96';
    c.fillText(scene.ring?'RING // OUTER LOOP':'CORE // TRANSFER',info.labels.sub.x,info.labels.sub.y);
    // Bolted air-return vent grille and emergency intercom service pad anchored to walls.
    const vp=info.fixtures.vent;
    rect(vp.x+18,vp.y+vp.h-2,20,vp.wallY-vp.y-vp.h+4,dark);
    rect(vp.x+22,vp.y+vp.h,12,vp.wallY-vp.y-vp.h+2,'#34465a');
    grate(vp.x,vp.y,vp.w,vp.h);
    const mp=info.fixtures.meeting;
    rect(mp.x+24,mp.wallY-2,8,mp.y-mp.wallY+4,dark);
    rect(mp.x+26,mp.wallY,4,mp.y-mp.wallY+2,'#ff7f5c');
    plate(mp.x,mp.y,mp.w,mp.h,'#18273c');
    rect(mp.x+6,mp.y+6,mp.w-12,mp.h-12,'#0d192b');
    stripes(mp.x+6,mp.y+mp.h-12,mp.w-12,6);
    // Connected heavy conduits (core / antenna -> trunk buses).
    for(const f of info.feedPipes){
      for(const s of f.segments)conduitSeg(s,14,'#8f5747','#d4b3a155');
      const last=f.segments.at(-1);
      flange(last.x2,last.y2,18,10);
      const first=f.segments[0];
      flange(first.x1,first.y1,10,16);
    }
    // Reactor battery copper risers anchored into bottom/top trunks.
    for(const bp of info.batteryPipes){
      for(const s of bp.segments)conduitSeg(s,10,'#c97e48','#ffcf9c66');
      const last=bp.segments.at(-1);
      flange(last.x2,last.y2,14,10);
    }
    // Equipment service runs anchored flush into trunk buses.
    for(const run of info.serviceRuns){
      for(const s of run.segments)conduitSeg(s,10,rim,'#dcefff44');
      const end=run.segments.at(-1);
      flange(end.x2,end.y2,18,10);
    }
    // Subtle operator mats beneath equipment approach points.
    for(const e of scene.equipment){
      const matY=e.y+e.h+12;
      if(matY+16<H-60&&!['cargo','core','antenna'].includes(e.kind)){
        const mx=snap(e.x+e.w/2-34);
        rect(mx,matY,68,16,'#09132170');
        rect(mx+2,matY+2,64,12,'#192a3d78');
        rect(mx+4,matY+2,60,2,accent+'40');
      }
      // Crisp stepped octagonal landmark plinth dashes (replacing arc stroke).
      if(e.kind==='specimen'||e.kind==='core'||e.kind==='antenna'){
        const l=e.x-16,r=e.x+e.w+16,t=e.y-16,b=e.y+e.h+16;
        for(let x=l+16;x<r-20;x+=24){rect(x,t,14,4,accent+'66');rect(x,b-4,14,4,accent+'66')}
        for(let y=t+16;y<b-20;y+=24){rect(l,y,4,14,accent+'66');rect(r-4,y,4,14,accent+'66')}
        rect(l,t,12,4,accent+'99');rect(l,t,4,12,accent+'99');
        rect(r-12,t,12,4,accent+'99');rect(r-4,t,4,12,accent+'99');
        rect(l,b-4,12,4,accent+'99');rect(l,b-12,4,12,accent+'99');
        rect(r-12,b-4,12,4,accent+'99');rect(r-4,b-12,4,12,accent+'99');
      }
      if(e.kind==='bed'){
        rect(e.x-10,e.y-10,e.w+20,e.h+24,'#79ece118');
        for(const a of [e.x-8,e.x+e.w+4])rect(a,e.y,4,e.h,'#7be8cf66');
      }
      if(e.kind==='rack'||e.kind==='battery'){
        for(let i=0;i<3;i++)grate(e.x-16,e.y+i*32,16,30);
      }
      if(e.kind==='cargo'){
        for(let j=0;j<2;j++)for(let k=0;k<2;k++){
          c.save();c.translate(e.x+(j?e.w+10:-10),e.y+(k?e.h+12:-10));c.scale(j?-1:1,k?-1:1);
          rect(0,0,26,4,'#f2bc6fab');rect(0,4,4,14,'#f2bc6fab');c.restore();
        }
      }
      if(e.kind==='specimen'){
        // Containment drain grate + restrained seepage below the tank valve.
        const dx=snap(e.x+e.w/2-28),dy=snap(e.y+e.h+6);
        grate(dx,dy,56,14);
        rect(dx+12,dy+16,12,4,'#8dc16748');
        rect(dx+18,dy+20,22,4,'#8dc16736');
        rect(dx+30,dy+24,8,4,'#8dc1672c');
      }
      rect(e.x-4,e.y+6,e.w+10,e.h+12,'#0006');
      for(const k of [e.x+12,e.x+e.w-36])plate(k,e.y+e.h-4,24,14,rim);
    }
    c.restore();
    function wall(a,b,side,capL=false,capR=false){
      const y=side?-10:0;
      if(b<=a)return;
      c.save();c.translate(0,y);
      rect(a,-54,b-a,112,dark);
      pipe(a,-48,b-a,'#37455c',capL,capR);
      pipe(a,-28,b-a,'#704752',capL,capR);
      rect(a,-10,b-a,12,'#293b52');
      let x=a;
      const n=Math.max(1,Math.round((b-a)/98));
      for(let i=0;i<n;i++){
        const pw=Math.round((b-a)*(i+1)/n/2)*2+a-x;
        const heavy=i%3===0;
        plate(x,0,pw,52,heavy?'#435972':'#31445d');
        if(pw>34){
          plate(x+6,8,pw-12,26,ink);
          if(heavy)grate(x+8,10,pw-16,20);
          else {
            rect(x+14,16,pw-28,6,'#0d1a2c');rect(x+16,16,pw-32,4,accent);
            if(pw>70)rect(x+22,24,22,2,rim);
          }
          pin(x+6,38);pin(x+pw-10,38);
          rect(x+16,40,pw-32,4,heavy?rim:base);
        }
        if(i%2===0){
          plate(x-3,-54,14,98,'#36455a');
          rect(x,-26,8,8,'#172535');
        }
        x+=pw;
      }
      rect(a,52,b-a,6,ink);rect(a,52,b-a,2,rim);
      rect(a,58,b-a,12,'#0004');
      c.restore();
    }
    for(const [edge,[x,y,turn]] of Object.entries(axes)){
      c.save();c.translate(x,y);c.rotate(turn*Math.PI/2);
      const side=turn%2===1,len=side?H:W,edgeStart=side?64:54,edgeEnd=len-edgeStart;
      let start=edgeStart,fromDoor=false;
      for(const gate of gates.filter(g=>g.edge===edge).sort((a,b)=>a.u-b.u)){
        const u=gate.u;
        wall(start,u-66,side,fromDoor,true);
        // An actual break through all wall layers. The shaft continues into space.
        rect(u-66,-192,132,248,dark);
        for(let i=-188;i<64;i+=24)plate(u-44,i,88,24,i<-60?'#0e192b':'#243447');
        for(const dx of [-66,44]){
          plate(u+dx,-192,22,248,'#344861');
          for(let k=-170;k<0;k+=40)rect(u+dx+6,k,8,12,accent+'99');
        }
        stripes(u-46,side?48:58,92);
        if(document.documentElement.dataset.light!=='off')glow(u,60,94,accent);
        start=u+66;
        fromDoor=true;
      }
      wall(start,edgeEnd,side,fromDoor,false);
      c.restore();
    }
    for(let i=0;i<4;i++){
      c.save();c.translate(i%2?W:0,i>1?H:0);c.scale(i%2?-1:1,i>1?-1:1);
      plate(-8,-12,66,78,'#263a51');plate(4,0,46,54,face);grate(10,8,34,26);
      for(let k=0;k<4;k++)rect(12+k*8,40,4,6,k<3?accent:ink);
      for(let k=0;k<5;k++)rect(44,56+k*6,42-k*6,6,k%2?ink:'#344860');
      c.restore();
    }
    if(document.documentElement.dataset.light!=='off'){
      for(const {kind,x,y,w,h} of scene.equipment){
        if(['core','specimen','medical','antenna','security'].includes(kind))glow(x+w/2,y+h/2,Math.max(160,w*.78),accent);
      }
    }
    for(const {x,y,w,h,kind} of scene.equipment){
      const offset=kind==='core'?8:4;
      for(const a of [x+offset,x+w-34-offset]){
        plate(a,y+h+4,34,14,ink);
        for(let k=0;k<4;k++)rect(a+4+6*k,y+h+8,4,4,k===0?accent:k===1?'#ffc475':'#364956');
      }
      for(const a of [x-8,x+w]){
        rect(a,y+8,8,h-12,dark);
        for(let b=12;b<h-8;b+=8){
          rect(a,y+b,8,4,face);
          rect(a,y+b,8,2,'#bcdde15a');
        }
      }
      rect(x+12,y+h,w-24,8,accent+'18');
      rect(x+16,y+h+8,w-32,10,accent+'11');
      rect(x+20,y+h+18,w-40,10,accent+'0a');
      rect(x+24,y+h+28,w-48,12,accent+'05');
    }
    return canvas;
  }
  function gate(edge,label){
    const side=edge==='left'||edge==='right';
    const frame=`<rect width="132" height="64" fill="#07101c"/>
      <path fill="#18263b" d="M12 4H120V62H12Z"/>
      <path stroke="#394962" stroke-width="5" d="M18 19H114M18 31H114M18 43H114M18 55H114"/>
      ${[0,1].map(j=>`<g transform="${j?'translate(132 0) scale(-1 1)':''}">
        <svg x="18" y="6" width="48" height="52" overflow="hidden">
          <g class="shutter"><rect width="48" height="52" fill="#8394a9"/>
          <path fill="#445771" d="M0 4H43V46H0Z"/><path fill="#22374d" d="M0 8H28L36 16V34L28 42H0Z"/>
          <path fill="#111e31" d="M0 12H26L32 18V30L26 36H0Z"/>
          <path d="M6 20h18M6 26h12" stroke="#71869c" stroke-width="2"/>
          <rect x="40" width="6" height="52" fill="#081120"/><rect x="40" y="14" width="3" height="22" fill="currentColor"/></g>
        </svg>
        <path fill="#637890" d="M0 0H24L18 16V54L24 64H0Z"/>
        <path fill="#243447" d="M3 4H17L12 14V52L16 60H3Z"/>
        <path stroke="currentColor" stroke-width="5" d="M7 16V42"/>
        <path stroke="#b5c6d7" stroke-width="2" d="M6 8H12M6 54H12"/></g>`).join('')}
      <path d="M22 4H110M22 60H110" stroke="#284157" stroke-width="8"/>
      <rect x="19" width="94" height="6" fill="#7b8da1"/><rect x="19" y="58" width="94" height="5" fill="#53677c"/>
      <path d="M25 2H107M25 60H107" stroke="currentColor" stroke-width="2" stroke-dasharray="8 8"/>
      <rect class="gate-led" x="62" y="1" width="8" height="4" fill="currentColor"/>
      <path d="M8 48H12M120 48H124" stroke="#bdd3d9" stroke-width="3"/>`;
    return `<svg class="pressure-gate" viewBox="0 0 ${side?'64 132':'132 64'}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" shape-rendering="crispEdges">
      <g transform="${side?'translate(64 0) rotate(90)':''}">${frame}</g></svg>
      <span class="gate-sign">${esc(label)}</span>`;
  }
  // The collision base stays on the deck. Raised housings sort against boots.
  function housings(scene,world){
    return scene.equipment.map(({x,y,w,h,kind},i)=>{
      const head=document.createElement('div');
      head.className='machine-head '+kind;
      head.setAttribute('aria-hidden','true');
      const rise=['core','rack','cargo','security'].includes(kind)?28:18;
      Object.assign(head.style,{left:(x+8)+'px',top:(y-rise)+'px',width:(w-16)+'px',
        height:(rise+3)+'px',zIndex:String(y+h+9)});
      const code=palettes[scene.room][3];
      head.innerHTML=`<i></i><b>${code}–${i+1}</b><i></i>`;
      world.append(head);
      return {head,x,y,w,rise};
    });
  }
  // Lightweight pixel-art exhaust fans and viewport scenery anchored via computeLayout().
  function ambient(scene,links){
    const info=computeLayout(scene,links);
    const layer=document.createElement('div');
    layer.className='ambient-layer';
    layer.setAttribute('aria-hidden','true');
    const items=[];
    // Exhaust fans seated inside real door-clear grates (up to 3 spaced across) + corner vent duct.
    const fanSvg=`<svg viewBox="0 0 16 16" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="1" width="14" height="14" fill="#091321"/><g class="fan-rotor" style="transform-origin:8px 8px"><path fill="#5d7891" d="M7 2h2v5h5v2H9v5H7V9H2V7h5Z"/><path fill="#a4c3d4" d="M7 2h2v2H7ZM12 7h2v2h-2ZM7 12h2v2H7ZM2 7h2v2H2Z"/><rect x="6" y="6" width="4" height="4" fill="#18293d"/><rect x="7" y="7" width="2" height="2" fill="#d9eef5"/></g></svg>`;
    const chosenGrates=[];
    const topGrates=info.grates.filter(g=>g.edge==='top');
    const botGrates=info.grates.filter(g=>g.edge==='bottom');
    if(topGrates.length)chosenGrates.push(topGrates[0]);
    if(topGrates.length>2)chosenGrates.push(topGrates[Math.floor(topGrates.length/2)]);
    if(botGrates.length>1)chosenGrates.push(botGrates[botGrates.length-2]);
    const fanSpecs=chosenGrates.map((g,i)=>({
      x:snap(g.x+g.w/2-8),y:snap(g.y+g.h/2-8),w:16,h:16,dur:(2.4+i*0.7).toFixed(1)
    }));
    const vp=info.fixtures.vent;
    fanSpecs.push({x:snap(vp.x+vp.w/2-9),y:snap(vp.y+vp.h/2-9),w:18,h:18,dur:'3.1'});
    fanSpecs.forEach((f,i)=>{
      const el=document.createElement('span');
      el.className='ambient-fan';
      el.style.cssText=`left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px;--fan-dur:${f.dur}s;--fan-delay:${-(i*0.6).toFixed(1)}s`;
      el.innerHTML=fanSvg;
      layer.append(el);
      items.push({el,x:f.x,y:f.y,w:f.w,h:f.h});
    });
    // Glazed viewport glass: the live exterior sits on the whole pane, framed per wall side and
    // row (sky above, planet below); twinkling stars and a drifting speck ride on top of it.
    info.windows.filter(w=>w.kind==='viewport').forEach((win,wi)=>{
      const el=document.createElement('span');
      el.className='ambient-window';
      const wx=win.x+10,wy=win.y+10,ww=68,wh=96;
      el.dataset.side=win.mirror?'right':'left';
      el.dataset.row=win.y<H/2?'top':'bottom';
      el.style.cssText=`left:${wx}px;top:${wy}px;width:${ww}px;height:${wh}px`;
      const stars=[[12,10],[48,22],[26,40]].map(([sx,sy],si)=>
        `<i class="win-star" style="left:${sx}px;top:${sy}px;--star-dur:${(2.3+si*0.8+wi*0.3).toFixed(1)}s;--star-delay:${-(wi*0.5+si*0.7).toFixed(1)}s"></i>`
      ).join('');
      const speck=`<b class="win-speck" style="top:${18+(wi%2)*14}px;--speck-dur:${11+wi*2}s;--speck-delay:${-(wi*3)}s"></b>`;
      el.innerHTML=stars+speck;
      layer.append(el);
      items.push({el,x:wx,y:wy,w:ww,h:wh});
    });
    return {layer,items};
  }
  return {paint,portals,gate,mount,housings,ambient,inspect:computeLayout};
})();
