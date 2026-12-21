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
  function mount(scene,p){
    const edge=P.wallEdge(scene,p);
    const anchor={top:{x:p.x,y:26},bottom:{x:p.x,y:H-26},left:{x:16,y:p.y},right:{x:W-16,y:p.y}}[edge];
    return {edge,anchor};
  }
  function portals(scene,links) {
    return links.map(name=>{
      const p=P.actionPoint(scene,'exit',name),{edge,anchor}=mount(scene,p);
      const u={top:p.x,right:p.y,bottom:W-p.x,left:H-p.y}[edge];
      return {name,edge,u,anchor};
    });
  }
  function paint(scene,links){
    const canvas=document.createElement('canvas');
    canvas.width=W/2+192;canvas.height=H/2+192;canvas.className='habitat';
    canvas.setAttribute('aria-hidden','true');
    const c=canvas.getContext('2d');
    if(!c)return null;
    c.setTransform(.5,0,0,.5,96,96);
    const [base,face,accent,number,department]=palettes[scene.room];
    const gates=portals(scene,links);
    const dark='#080f20',ink='#101c30',rim='#617994';
    let seed=Number(number)*137+(scene.ring?123:0);
    const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n)};
    function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
    function line(x,y,X,Y,color,width=2){
      c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.strokeStyle=color;c.lineWidth=width;c.stroke();
    }
    function plate(x,y,w,h,color=face){
      rect(x,y,w,h,dark);rect(x+2,y+2,w-4,h-6,color);
      rect(x+2,y+2,w-4,2,'#ffffff29');rect(x+2,y+h-6,w-4,2,'#0005');
      rect(x+2,y+4,2,h-10,'#ffffff11');
    }
    function pin(x,y){rect(x,y,4,6,dark);rect(x,y+2,4,2,rim)}
    function grate(x,y,w,h){
      plate(x,y,w,h,ink);
      for(let i=6;i<w-4;i+=6)rect(x+i,y+6,2,h-14,'#586a7d');
    }
    function glow(x,y,r,color){
      const g=c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color+'50');g.addColorStop(1,color+'00');
      rect(x-r,y-r,r*2,r*2,g);
    }
    function stripes(x,y,w){
      rect(x,y,w,10,dark);
      for(let j=2;j<w-8;j+=14)line(x+j,y+8,x+j+6,y+2,'#d69951',5);
    }
    function pipe(x,y,w,color){
      rect(x,y,w,14,dark);rect(x,y+2,w,8,color);rect(x,y+2,w,2,'#ffffff45');
      for(let j=8;j<w-10;j+=64){rect(x+j,y-2,8,16,ink);rect(x+j+2,y,4,10,rim)}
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
      if(scene.room==='MedBay')rect(x+8,y+h-10,18,2,'#96dfe766');
      for(let i=0;i<8;i++){
        const a=x+random((w-16)/2)*2+6,b=y+random((h-16)/2)*2+6;
        rect(a,b,2+random(4)*2,2,i%2?'#00000015':'#ffffff0a');
      }
    }
    const widths={Lab:96,Reactor:80,Storage:120,MedBay:96,Security:64,Communications:80};
    const w=widths[scene.room],h=scene.room==='Storage'?60:72;
    const boundary=new Path2D(scene.ring?'M112 56H1280Q1348 56 1348 124V572Q1348 640 1280 640H112Q44 640 44 572V124Q44 56 112 56':'M80 54H1312L1348 90V606L1312 642H80L44 606V90Z');
    c.save();c.clip(boundary);
    for(let y=14;y<H;y+=h)for(let x=0;x<W;x+=w)tile(x,y,w,h);
    // Shallow cable channels under smoked glass. Hardware stays flush so
    // these markings can never be mistaken for blocking equipment.
    for(const y of scene.ring?[94,H-120]:[106,H-135]){
      for(let x=78;x<W-146;x+=134){
        const width=124;
        rect(x,y,width,24,'#050d1c');
        for(let i=0;i<3;i++){
          rect(x+2,y+4+i*6,width-4,4,[rim,'#956340',accent+'9a'][i]);
          rect(x+4,y+4+i*6,width-8,2,'#ffffff2c');
        }
        for(let k=4;k<width-6;k+=24){
          rect(x+k,y+2,8,20,ink);rect(x+k,y+2,2,18,rim);
          rect(x+k+2,y+4,4,2,accent+'8a');
        }
        rect(x,y,width,24,'#07132376');
        line(x+32,y+22,x+52,y+2,'#c7ebff23',6);
      }
    }
    for(let i=0;i<60;i++){
      const x=66+random(W/2-74)*2,y=120+random(H/2-130)*2;
      if(y>H/2-84&&y<H/2+70)continue;
      rect(x,y,30,4,'#03091655');rect(x+3,y,10,2,accent+'36');
      rect(x+34,y,4,4,'#ffffff1c');
    }
    // Recessed observation strips. Flat glass stays traversable, and the sky
    // is part of the one-shot terrain paint, never a camera-sized animation.
    function viewport(x,y,mirror){
      c.save();c.translate(x,y);
      if(mirror){c.translate(88,0);c.scale(-1,1)}
      plate(0,0,88,122,'#425870');
      plate(4,4,80,112,ink);
      rect(10,10,68,96,'#060b1e');
      for(let i=0;i<34;i++)rect(10+2*random(33),10+2*random(46),2,2,shineColor(i));
      // A stepped planetary limb, atmosphere and city lights.
      for(let i=0;i<17;i++){
        const edge=78-2*Math.floor(Math.sqrt(300-(16-i)**2));
        const start=10+i*4;
        rect(start,edge,4,106-edge,'#172a49');
        rect(start,edge,4,4,'#548bad');
        rect(start,edge,4,2,'#b7eef5');
        rect(start,edge+8+random(6)*2,4,6,'#283f60');
        rect(start,edge+24+random(7)*2,2,2,i%3?'#dda878':'#6aaac4');
      }
      for(const row of [38,82]){
        rect(6,row,76,6,dark);rect(6,row,76,2,rim);
      }
      for(let i=0;i<9;i++)rect(12+i*4,32-i*2,8,2,'#b6edff44');
      for(const col of [4,80])for(const row of [4,108])pin(col,row);
      rect(22,110,44,2,accent);rect(26,114,36,2,'#06101b');
      c.restore();
    }
    for(const x of [68,W-156]){
      for(const y of [134,H-252]){
        if(!scene.equipment.some(e=>x+94>e.x&&x-6<e.x+e.w&&y+130>e.y&&y-6<e.y+e.h))
          viewport(x,y,x>W/2);
      }
    }
    // Inlaid department stencils: DNA, fusion, optics, cargo, aid and relay.
    const marks={
      Lab:['10001','01110','00100','01110','10001','01110','00100'],
      Reactor:['00100','10101','01110','11011','01110','10101','00100'],
      Security:['00000','01110','10001','10101','10001','01110','00000'],
      Storage:['00100','01110','10101','11111','10001','11111','00000'],
      MedBay:['00000','00100','00100','11111','00100','00100','00000'],
      Communications:['00000','10101','10101','00100','01110','00100','01110']
    };
    for(const x of [238,W-268]){
      for(let row=0;row<7;row++)for(let col=0;col<5;col++)
        if(marks[scene.room][row][col]==='1')rect(x+col*6,H/2-22+row*6,6,6,accent+'74');
    }
    // Painted traffic lanes, scuffed edges and service trenches.
    for(const y of [H/2-60,H/2+48]){
      rect(48,y,W-96,6,ink);
      for(let x=58;x<W-50;x+=46)rect(x,y+2,34,2,accent+'94');
    }
    for(let j=0;j<2;j++){
      c.save();if(j){c.translate(W,H);c.rotate(Math.PI)}
      for(let x=70;x<=W-150;x+=100)grate(x,66,96,20);
      for(let i=0;i<3;i++){
        const x=128+i*28;
        line(x,H/2-16,x+10,H/2-4,accent+'70',6);line(x+10,H/2-4,x,H/2+8,accent+'70',6);
      }
      for(let x=126;x<W-150;x+=216){
        rect(x,88,84,4,ink);rect(x+8,88,68,2,accent);
      }
      c.restore();
    }
    // Marked service areas are painted inside the same walkable outline.
    if(scene.ring){
      for(const y of [H/2-72,H/2+54]){
        rect(52,y,W-104,5,'#070d24');
        for(let x=60;x<W-60;x+=27)rect(x,y+1,19,2,'#d7ad71');
      }
      for(let x=65;x<W-70;x+=160){
        plate(x,H-95,122,28,'#12182e');
        rect(x+6,H-89,110,12,'#080e20');
        for(let i=0;i<8;i++)rect(x+10+random(98),H-88+random(9),2,2,shineColor(i));
      }
    }
    function shineColor(i){return i%3?'#52669e':'#d0ebff'}
    const feed=scene.equipment.find(e=>e.kind==='core'||e.kind==='antenna');
    if(feed){
      const cx=feed.x+feed.w/2,cy=feed.y+feed.h*.36;
      for(const side of [-1,1]){
        for(let n=0;n<2;n++){
          const startX=cx+side*(feed.w/2+68),endX=cx+side*274;
          const sy=cy-58+n*18;
          for(const [color,thick] of [[dark,16],[n?rim:'#a45d4c',10],['#ccd4ee55',3]]){
            line(cx,cy+n*18,startX-58*side,cy+n*18,color,thick);
            line(startX-58*side,cy+n*18,startX,sy,color,thick);
            line(startX,sy,endX,sy,color,thick);
          }
          for(let k=0;k<3;k++)plate(startX+side*k*42-4,sy-8,10,20,'#5f6e7c');
        }
      }
    }
    for(const {x,y,w,h,kind} of scene.equipment){
      if(kind==='specimen'||kind==='core'||kind==='antenna'){
        for(let i=0;i<2;i++){
          c.beginPath();c.arc(x+w/2,y+h/2,w*.5+22+i*12,0,Math.PI*2);
          c.setLineDash(i?[6,8]:[26,6]);c.lineWidth=i?3:2;c.strokeStyle=accent+'6b';c.stroke();c.setLineDash([]);
        }
      }
      if(kind==='bed'){
        rect(x-10,y-12,w+20,h+30,'#79ece11a');
        for(const a of [x-8,x+w+4])rect(a,y,4,h,'#7be8cf6a');
      }
      if(kind==='rack'||kind==='battery'){
        for(let i=0;i<3;i++)grate(x-16,y+i*32,16,30);
      }
    }
    c.save();c.translate((W-1200)/2,(H-600)/2);
    if(scene.room==='Security'){
      for(let x=197;x<=960;x+=84){rect(x,324,49,3,'#4baeff86');rect(x,330,25,2,'#649cff42')}
    }
    if(scene.room==='Storage'){
      for(const y of [276,326])for(let x=168;x<1020;x+=14)rect(x,y,10,6,'#110e0d45');
    }
    if(scene.room==='Storage')for(const y of [98,474])stripes(140,y,920);
    c.font='bold 30px monospace';c.fillStyle=accent+'71';c.fillText(number+' / '+department,212,314);
    c.font='bold 14px monospace';c.fillStyle=accent+'96';
    c.fillText(scene.ring?'RING    //    OUTER LOOP':'CORE    //    TRANSFER',790,334);
    if(scene.room==='MedBay')for(const x of [480,720]){
      rect(x-18,292,36,12,accent+'59');rect(x-6,280,12,36,accent+'59');
    }
    // Bay markings are part of the static floor and never cover boot contact points.
    if(scene.room==='Storage'){
      for(const row of [262,340]){
        rect(70,row,1060,12,ink);
        rect(70,row+2,1060,4,rim);
        for(let x=80;x<1120;x+=32)pin(x,row+4);
      }
    }
    c.restore();
    if(scene.room==='Lab'){
      for(const e of scene.equipment.filter(item=>item.kind==='bench')){
        const y=e.y<H/2?e.y+e.h+5:e.y-22;
        plate(e.x+14,y,132,18,ink);
        for(let i=0;i<8;i++)rect(e.x+22+i*15,y+4,10,8,i===5?'#ff8b89':accent);
      }
    }
    c.save();c.translate((W-1200)/2,(H-600)/2);
    if(scene.room==='Communications'){
      for(let x=370;x<700;x+=10){
        const h=4+Math.round(22*Math.abs(Math.sin(x*.029)*Math.cos(x*.113)));
        rect(x,300-h,5,h*2,accent+'8a');
      }
    }
    if(scene.room==='Security'){
      for(const x of [342,794]){
        for(let n=0;n<5;n++)line(x,204,x+16*n-32,250,accent+'45',4);
        rect(x-10,206,20,6,accent);
      }
    }
    c.restore();
    if(scene.room==='Reactor'){
      for(const e of scene.equipment.filter(item=>item.kind==='battery')){
        const x=e.x+e.w/2;
        for(let i=0;i<3;i++)pipe(x-64,e.y-35+i*10,128,i===1?'#e98d50':'#a85335');
      }
    }
    if(scene.room==='MedBay'){
      for(const e of scene.equipment.filter(item=>item.kind==='bed')){
        const y=e.y+e.h+6;
        for(let i=0;i<16;i++)rect(e.x+10+12*i,y,8,6,i%4?'#64b5b3':'#d7fcec');
        rect(e.x+e.w-31,e.y-14,22,6,accent);
      }
    }
    // Floor-level service runs and wear stop at the machinery footprints.
    for(const {x,y,w,h,kind} of scene.equipment){
      const x0=2*Math.round((x+w*.74)/2),y0=y+h/2;
      if(['rack','battery','bench','bed','console','security'].includes(kind)){
        const end=y0<H/2?80:H-78;
        for(let i=0;i<2;i++){
          const a=x0+10*i;
          line(a,y0,a,end,ink,10);line(a,y0,a,end,i?rim:face,4);
        }
        plate(x0-8,end-6,26,14,rim);pin(x0,end-4);
      }
      if(kind==='cargo'){
        for(let j=0;j<2;j++)for(let k=0;k<2;k++){
          c.save();c.translate(x+(j?w+10:-10),y+(k?h+12:-10));c.scale(j?-1:1,k?-1:1);
          rect(0,0,26,4,'#f2bc6fab');rect(0,4,4,14,'#f2bc6fab');c.restore();
        }
      }
      if(kind==='specimen'){
        for(let i=0;i<19;i++){
          const a=x+random(90)*2,b=y+h+12+random(22)*2;
          rect(a,b,4+random(6)*2,4,'#8dc16745');
        }
      }
      for(let n=0;n<3;n++){
        const a=x+12+random(40)*2,b=y-10-random(6)*2;
        line(a,b,a+12,b-6,'#adbec41f',2);
      }
      rect(x-4,y+6,w+10,h+12,'#0006');
      for(const k of [x+12,x+w-36])plate(k,y+h-4,24,14,rim);
    }
    c.restore();
    function wall(a,b,side){
      const y=side?-10:0;
      if(b<=a)return;
      c.save();c.translate(0,y);
      rect(a,-54,b-a,112,dark);
      pipe(a,-48,b-a,'#37455c');pipe(a,-28,b-a,'#704752');
      rect(a,-10,b-a,12,'#293b52');
      let x=a;
      const n=Math.max(1,Math.round((b-a)/98));
      for(let i=0;i<n;i++){
        const W=Math.round((b-a)*(i+1)/n/2)*2+a-x;
        const heavy=i%3===0;
        plate(x,0,W,52,heavy?'#435972':'#31445d');
        if(W>34){
          plate(x+6,8,W-12,26,ink);
          if(heavy)grate(x+8,10,W-16,20);
          else {
            rect(x+14,16,W-28,6,'#0d1a2c');rect(x+16,16,W-32,4,accent);
            if(W>70)rect(x+22,24,22,2,rim);
          }
          pin(x+6,38);pin(x+W-10,38);
          rect(x+16,40,W-32,4,heavy?rim:base);
        }
        if(i%2===0){
          plate(x-3,-54,14,98,'#36455a');
          rect(x,-26,8,8,'#172535');
        }
        x+=W;
      }
      rect(a,52,b-a,6,ink);rect(a,52,b-a,2,rim);
      rect(a,58,b-a,12,'#0004');
      c.restore();
    }
    for(const [edge,[x,y,turn]] of Object.entries(axes)){
      c.save();c.translate(x,y);c.rotate(turn*Math.PI/2);
      const side=turn%2===1,len=side?H:W;
      let start=side?64:54;
      for(const gate of gates.filter(g=>g.edge===edge).sort((a,b)=>a.u-b.u)){
        const u=gate.u;
        wall(start,u-66,side);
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
      }
      wall(start,len-(side?64:54),side);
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
    // Contact shadows, access plates, banks of indicator lamps and cooling
    // fins surround each piece of machinery, below every actor.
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
      const gleam=c.createLinearGradient(x,y+h,x,y+h+42);
      gleam.addColorStop(0,accent+'24');gleam.addColorStop(1,accent+'00');
      rect(x+12,y+h,w-24,42,gleam);
    }
    // Diffuse falloff stays behind actors and interaction markers.
    const shade=c.createRadialGradient(W/2,H/2-20,150,W/2,H/2,800);
    shade.addColorStop(0,'#00051000');shade.addColorStop(1,'#00071273');
    rect(-190,-190,W+380,H+380,shade);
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
  return {paint,portals,gate,mount,housings};
})();
