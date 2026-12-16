// Instrument panels share the original input, cancellation and server completion path.
window.Instruments = (() => {
  const designs = {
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
    if(kind==='wires')patch(el);
    if(kind==='restore') el.querySelectorAll('.memory-cell').forEach((c,i)=>c.textContent=['I','II','III','IV'][i]);
    if(kind==='encrypt')el.querySelector('.minigame-instruction').textContent='Key in the four-digit cipher';
    if(kind==='calibrate')el.querySelector('.minigame-instruction').textContent='Align the sensor with the striped band';
    if(kind==='cleanse'){
      el.querySelector('.minigame-instruction').textContent='Hold to purge the contaminated sample';
      el.querySelector('#scan-btn').textContent='Hold to cleanse';
    }
    if(kind==='reboot')el.querySelector('#hold-btn').textContent='Hold to reboot';
    const badge=el.querySelector('.hold-ring-icon');
    if(badge)badge.innerHTML='<span class="charge">0%</span>';
    const slider=el.querySelector('#stab-sl');
    if(slider)slider.addEventListener('input',()=>el.style.setProperty('--level',slider.value+'%'));
  }
  return {mount};
})();
