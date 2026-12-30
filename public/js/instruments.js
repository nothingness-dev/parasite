// Instrument panels share the original input, cancellation and server completion path.
window.Instruments = (() => {
  const designs = {
    delivery:['COLD CHAIN','#8cffcb','M14 4H46V28H14ZM26 16H34M30 12V20'],
    wires:['PATCH BAY','#72ede2','M2 8H19Q28 8 28 16T37 24H59M2 24H19Q25 24 29 16T38 8H59'],
    memory:['CORE SEQUENCE','#ffbe6a','M2 25V12H13V25H22V5H33V25H44V16H55V25'],
    restore:['CARRIER LOCK','#d2a7ff','M2 16H10L14 10L19 23L24 3L30 29L35 6L40 23L45 9L50 16H59'],
    code:['ACCESS CONTROL','#9cd3ff','M17 12V9A11 8 0 0 1 39 9V12M10 13H46V29H10ZM28 18V24'],
    encrypt:['CIPHER BLOCK','#cfa4ff','M2 8H17V22H2ZM24 8H39V22H24ZM46 8H60V22H46ZM17 15H24M39 15H46'],
    stabilize:['FLUX CONTROL','#ffab75','M2 26Q29 -14 58 26M29 26L41 9M9 26H50'],
    calibrate:['OPTICAL AXIS','#82f9db','M30 0V32M14 16H46M30 4A12 12 0 1 1 29.9 4'],
    scan:['SPECTROMETER','#9bffb9','M6 26V12M14 26V5M22 26V16M30 26V2M38 26V6M46 26V15M54 26V20'],
    cleanse:['STERILIZER','#ff92ab','M28 2V30M14 16H42M18 6L38 26M18 26L38 6M4 10V22M52 10V22'],
    reboot:['POWER BUS','#ffd78a','M28 1V15M20 6A13 13 0 1 0 36 6M2 16H10M46 16H58']
  };
  function patch(content) {
    const surface=content.querySelector('#wires-wrap');
    const svg=surface.querySelector('svg');
    let lead;
    function cancel(){
      lead?.line.remove();
      lead=null;
    }
    surface.addEventListener('pointerdown',event=>{
      const start=event.target.closest('.wire-node:enabled');
      if(!event.isPrimary || event.button!==0 || !start || lead)return;
      const line=document.createElementNS(svg.namespaceURI,'path');
      line.setAttribute('stroke',start.dataset.color);
      line.setAttribute('stroke-width',3);
      line.setAttribute('fill','none');
      svg.append(line);
      start.setPointerCapture(event.pointerId);
      lead={start,line,id:event.pointerId};
    });
    surface.addEventListener('pointermove',event=>{
      if(lead?.id!==event.pointerId)return;
      const box=svg.getBoundingClientRect(), from=lead.start.getBoundingClientRect();
      const x=from.left+from.width/2-box.left, y=from.top+from.height/2-box.top;
      const tx=event.clientX-box.left, ty=event.clientY-box.top;
      lead.line.setAttribute('d',`M${x} ${y}Q${(tx+x)/2} ${Math.max(y,ty)+20} ${tx} ${ty}`);
    });
    surface.addEventListener('pointerup',event=>{
      if(lead?.id!==event.pointerId)return;
      const end=document.elementFromPoint(event.clientX,event.clientY)?.closest('.wire-node:enabled');
      const {start}=lead;
      cancel();
      if(!end || end.dataset.side===start.dataset.side)return;
      // Select an endpoint on the previous side first if a tap already selected it.
      const first=surface.querySelector(".selected")?.dataset.side===end.dataset.side?end:start;
      first.click();
      (first===end?start:end).click();
    });
    surface.addEventListener('lostpointercapture',cancel);
    surface.addEventListener('pointercancel',cancel);
    trackMinigameCleanup(cancel);
  }
  function mount(el,kind){
    if (!Object.hasOwn(designs,kind)) return;
    const [label,tint,trace]=designs[kind];
    el.style.setProperty('--signal',tint);
    el.insertAdjacentHTML('afterbegin',`<div class="instrument-face" aria-hidden="true">
      <svg viewBox="0 0 62 32"><path stroke="currentColor" stroke-width="3" fill="none" d="${trace}"/></svg>
      ${label}<i></i></div>`);
    if(el.querySelector(".service-bench"))return;
    if(kind==="wires")patch(el);
    if(kind==='reboot')breakers(el);
    if(kind==='reboot' && document.documentElement.dataset.hold!=='toggle')el.querySelector('#hold-btn').textContent='Hold to reboot';
    const badge=el.querySelector('.hold-ring-icon');
    if(badge)badge.innerHTML='<span class="charge">0%</span>';
    const slider=el.querySelector('#stab-sl');
    if(slider)slider.addEventListener('input',()=>el.style.setProperty('--level',slider.value+'%'));
  }
  function run(el,kind,success){
    if(!['restore','cleanse','calibrate','encrypt','delivery'].includes(kind))return false;
    el.innerHTML='<section class="workbench"><p class="minigame-instruction"></p><b></b><div class="bank"></div><output></output></section>';
    const bank=el.querySelector('.bank'),readout=el.querySelector('output'),target=el.querySelector('b');
    const hint=text=>el.querySelector('p').textContent=text;
    let finished=false;
    const finish=()=>{
      if(finished)return;
      finished=true;
      for(const field of el.querySelectorAll('button,input'))field.disabled=true;
      readout.textContent='Signal confirmed';
      success();
    };
    const add=(label,fn)=>{
      const b=document.createElement('button');b.type='button';b.textContent=label;
      b.onclick=()=>{if(!finished){sfx('patch');fn(b)}};
      bank.append(b);return b;
    };
    const pick=n=>Math.floor(Math.random()*n);
    if(kind==='cleanse'){
      hint('Isolate the ruptured cells marked ×. Healthy cells are round.');
      bank.className='cells';
      const spores=new Set();
      while(spores.size<4){
        let index=pick(16);
        while(spores.has(index))index=(index+1)%16;
        spores.add(index);
      }
      for(let i=0;i<16;i++){
        const bad=spores.has(i);
        const b=add(bad?'×':'○',cell=>{
          if(!bad){readout.textContent='Healthy · leave intact';return}
          cell.disabled=true;cell.textContent='✓';spores.delete(i);
          readout.textContent=spores.size+' ruptures remaining';
          if(!spores.size)finish();
        });
        b.setAttribute('aria-label',(bad?'Ruptured ':'Healthy ')+(i+1));
        if(bad)b.className='bad';
      }
      readout.textContent=spores.size+' ruptures remaining';
    }else if(kind==='calibrate'){
      hint('Rotate both mirrors clockwise to the marked angles.');
      const goals=[1+pick(3),1+pick(3)],values=[0,0];
      target.textContent=goals.map(v=>v*90+'°').join('   /   ');
      readout.textContent='0° / 0°';
      goals.forEach((v,i)=>{
        const b=add('↑',()=>{
          values[i]=(values[i]+1)%4;
          b.textContent=['↑','→','↓','←'][values[i]];
          b.setAttribute('aria-label','Mirror '+(i+1)+' · '+values[i]*90+'°');
          readout.textContent=values.map(n=>n*90+'°').join(' / ');
          if(values.every((n,j)=>n===goals[j]))finish();
        });
        b.className='optic';b.setAttribute('aria-label','Mirror '+(i+1)+' · 0°');
      });
    }else if(kind==='restore'){
      hint('Tune the frequency, then match the phase. Lock each trace.');
      const input=document.createElement('input');
      input.type='range';input.min=0;input.max=20;input.value=10;input.setAttribute('aria-label','Receiver channel');
      input.oninput=()=>readout.textContent='RX '+input.value;
      bank.append(input);
      const channels=[1+pick(8),12+pick(8)];
      const trace=document.createElementNS('http://www.w3.org/2000/svg','svg');
      trace.setAttribute('viewBox','0 0 220 54');
      trace.setAttribute('aria-hidden','true');
      trace.style.width='min(260px,100%)';
      bank.before(trace);
      const wave=(value,style)=>{
        const points=Array.from({length:111},(_,i)=>{
          const a=channels.length===2?(value+4)*i/70:i/5+value*Math.PI/10;
          return 2*i+','+(27+19*Math.sin(a)).toFixed(1);
        });
        return `<polyline points="${points.join(' ')}" fill="none" stroke-width="2" ${style}/>`;
      };
      input.oninput=()=>{
        readout.textContent=(channels.length===2?'Channel ':'Phase ')+input.value+' / 20';
        trace.innerHTML=wave(channels[0],'stroke="#9bfdea"')+wave(+input.value,'stroke="#ffb571" stroke-dasharray="4 3"');
      };
      const update=()=>{
        target.textContent=(channels.length===2?'CH ':'PH ')+channels[0];
        input.setAttribute('aria-label',channels.length===2?'Receiver channel':'Signal phase');
        input.oninput();
      };
      update();
      add('Lock carrier',()=>{
        if(Number(input.value)!==channels[0]){readout.textContent='Retune · RX '+input.value;return}
        channels.shift();
        if(channels.length)update();else finish();
      });
    }else if(kind==='delivery'){
      hint('Seat the transport capsule. Close both clamps before releasing the seal.');
      let locked=0;
      for(const name of ['Left clamp','Right clamp'])add(name,b=>{
        b.disabled=true;b.textContent='Locked';release.disabled=++locked!==2;
      });
      const release=add('Release seal',finish);release.disabled=true;
    }else{
      hint('Decode the header. Select its symbols from right to left.');
      const parts=['◆','▲','■','●'],order=[...parts];
      for(let i=3;i>0;i--){const j=pick(i+1);[order[i],order[j]]=[order[j],order[i]]}
      target.textContent=order.join(' ');
      let step=0;
      for(const part of parts)add(part,()=>{
        if(order[3-step]!==part){step=0;readout.textContent='Mismatch · restart at the right';return}
        readout.textContent='▰'.repeat(++step)+'▱'.repeat(4-step);
        if(step===4)finish();
      });
    }
    return true;
  }
  function breakers(el){
    const hold=el.querySelector('#hold-btn');
    hold.disabled=true;
    const group=document.createElement('div');group.className='breaker';
    el.querySelector('p').textContent='Route power from AUX to BUS to CPU, then start the drive.';
    let next=0;
    for(const [index,name] of ['CPU','AUX','BUS'].entries()){
      const button=document.createElement('button');button.type='button';button.textContent=name;
      button.onclick=()=>{
        if(index!==[1,2,0][next]){
          el.querySelector('p').textContent='No feed · connect '+['AUX','BUS','CPU'][next]+' first';return;
        }
        button.disabled=true;sfx('patch');
        el.querySelector('p').textContent='AUX → BUS → CPU';
        if(++next===3){hold.disabled=false;hold.focus()}
      };
      group.append(button);
    }
    hold.before(group);
  }
  return {mount,run};
})();
