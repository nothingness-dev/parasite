window.Orbit = (() => {
  const root=document.documentElement;
  const panel=document.getElementById('audio-settings-panel');
  const scene=document.querySelector('.orbital-scene');
  const logo = new Image();
  logo.alt = "PARASITE";
  logo.onload = () => document.querySelector(".logo-title").replaceChildren(logo);
  logo.src = "/art/wordmark.svg";
  const game=document.getElementById('screen-game');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const quality=['Auto','Low','Medium','High','Ultra'];
  const low=panel.querySelector('[data-preference=lowFx]');
  const prefs={quality:'Auto',particles:true,lighting:true,parallax:true,contrast:false,
    distinguish:false,large:false,quiet:false,ambient:35,effects:100,music:25};
  try {
    const saved=JSON.parse(localStorage.getItem('parasite_display_v2')||'{}');
    for(const key of Object.keys(prefs)) {
      if(typeof saved[key]===typeof prefs[key]) prefs[key]=saved[key];
    }
  } catch {}
  if(!quality.includes(prefs.quality))prefs.quality='Auto';
  const save=()=>{try{localStorage.setItem('parasite_display_v2',JSON.stringify(prefs))}catch{}};
  const fields=document.createElement('div');
  fields.className='orbit-controls';
  fields.innerHTML=`<label>Quality<select id="render-tier">${quality.map(q=>`<option>${q}</option>`).join('')}</select></label>`;
  panel.append(fields);
  const tier=fields.querySelector('select');
  tier.value=prefs.quality;
  const canvas=document.createElement('canvas');
  canvas.className='orbital-dust';
  canvas.ariaHidden='true';
  const ctx=canvas.getContext('2d');
  let current='', count=-1, slowDisplay=false;
  // One bounded sample after warm-up. Never oscillate between levels in a match.
  let last=0, sampled=0, late=0;
  function probe(t){
    if(document.hidden || prefs.quality!=='Auto' || prefersReducedMotion())return;
    if(last && sampled>10 && t-last>27)late++;
    last=t;
    if(++sampled<72)requestAnimationFrame(probe);
    else if(late>14){slowDisplay=true;refresh()}
  }
  requestAnimationFrame(probe);
  const particles=Array.from({length:164},(_,i)=>[Math.random(),Math.random(),i%5?1:2]);
  function refresh(){
    const auto=(slowDisplay || navigator.hardwareConcurrency<=4 || navigator.deviceMemory<=4 || matchMedia('(pointer:coarse)').matches)?'Medium':'High';
    const level=root.dataset.lowFx==='on'?'Low':(prefs.quality==='Auto'?auto:prefs.quality);
    const still=prefersReducedMotion() || level==='Low';
    root.dataset.quality=level;
    root.toggleAttribute('data-adaptive',prefs.quality==='Auto');
    root.dataset.moving=still?'off':'on';
    for(const key of ['contrast','distinguish','large','quiet'])root.dataset[key]=prefs[key]?'on':'off';
    root.dataset.light=prefs.lighting&&level!=='Low'?'on':'off';
    if(still||!prefs.parallax)scene.style.translate='';
    const host=current==='screen-landing'?scene:current==='screen-game'?document.querySelector('#room-interior:not([hidden]) .interior-world'):null;
    const total=ctx&&host&&prefs.particles&&!still&&!document.hidden?({Medium:32,High:84,Ultra:164}[level]||0):0;
    if(!total)canvas.remove();
    else {
      if(canvas.parentNode!==host)host.append(canvas);
      if(count!==total){
        canvas.width=level==='Ultra'?1440:920;
        canvas.height=canvas.width/2;
        for(const [u,v,r] of particles.slice(0,total)){
          ctx.fillStyle=r===2?'#f6deb5':'#c8f4ff';
          ctx.fillRect(u*canvas.width,v*canvas.height,r,r);
        }
        count=total;
      }
    }
    root.classList.toggle('page-hidden',document.hidden);
  }
  function apply(){
    ParasiteAudio.setMix(prefs.ambient/100,prefs.effects/100,prefs.music/100);
    refresh();
  }
  tier.onchange=()=>{
    prefs.quality=tier.value;
    if((tier.value==='Low')!==(root.dataset.lowFx==='on'))low.click();
    save();refresh();
  };
  low.addEventListener('click',()=>{
    if(root.dataset.lowFx==='on')prefs.quality='Low';
    else if(prefs.quality==='Low')prefs.quality='Auto';
    tier.value=prefs.quality;save();refresh();
  });
  panel.querySelector('[data-preference=still]').addEventListener('click',refresh);
  for(const [key,label] of Object.entries({ambient:'Ambient',effects:'Effects',music:'Menu music',particles:'Particles',lighting:'Lighting',parallax:'Parallax',contrast:'High contrast',distinguish:'Color cues + patterns',large:'Larger text & controls',quiet:'Reduce flashing'})){
    const row=document.createElement('label');
    const input=document.createElement('input');
    input.type=typeof prefs[key]==='boolean'?'checkbox':'range';
    input.dataset.option=key;
    if(input.type==='checkbox')input.checked=prefs[key];
    else {input.min=0;input.max=100;input.value=prefs[key]}
    input.oninput=()=>{
      prefs[key]=input.type==='checkbox'?input.checked:input.valueAsNumber;
      apply();save();
    };
    row.append(label,input);fields.append(row);
  }
  const landing=scene.closest('#screen-landing');
  landing.addEventListener('pointerleave',()=>scene.style.translate='');
  landing.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse'||!prefs.parallax||root.dataset.moving==='off')return;
    scene.style.translate=`${(e.clientX/innerWidth-.5)*12}px ${(e.clientY/innerHeight-.5)*8}px`;
  });
  document.addEventListener('visibilitychange',refresh);
  reduce.addEventListener('change',refresh);
  new MutationObserver(refresh).observe(document.getElementById('room-interior'),{attributes:true,attributeFilter:['hidden']});
  function station(){
    if(current!=='screen-game')return;
    game.dataset.emergency=G.activeSabotage?.type||'';
    game.dataset.chart=G.map?.id||'station_core';
    game.dataset.observer=G.isAlive?'off':'on';
    ParasiteAudio.setScene(G.isAlive?G.currentRoom:'');
    refresh();
  }
  window.addEventListener('station-rendered',station);
  function screen(id){
    current=id;
    if(id==='screen-game')station();
    else {
      ParasiteAudio.setScene(id.replace('screen-',''));
      refresh();
    }
  }
  function verdict(data){
    const pane=document.getElementById('results-icon');
    document.querySelector('.airlock-window')?.remove();
    if(!data.ejected || data.tie)return;
    const strip=document.createElement('div');
    strip.className='airlock-window';
    strip.ariaHidden='true';
    strip.innerHTML=window.Incident?.eject(data.ejected,data.kit)||flightSuit(playerColorById(data.ejected),data.ejected);
    const skip=document.createElement('button');
    skip.type='button';
    skip.textContent='Skip animation';
    skip.className='skip-film';
    skip.onclick=()=>{strip.remove();document.getElementById('btn-view-results')?.focus()};
    strip.removeAttribute('aria-hidden');
    strip.append(skip);
    strip.addEventListener('animationend',e=>{if(e.animationName==='in-flight')skip.remove()});
    pane.before(strip);
    sfx('hatch');
  }
  function showRecordedSector(container, event) {
    container.replaceChildren();
    const geometry = window.StationMapGeometry;
    if (!geometry?.rooms.includes(event?.room) || !Object.hasOwn(geometry.layouts, event.mapId)) return '';
    const layout = geometry.layouts[event.mapId];
    const shell = geometry.shells[event.mapId];
    // Draw only the known sector. The event log contains no continuous track.
    const element = (tag, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      return node;
    };
    const plan = element('svg', {viewBox:'0 0 100 100', width:'100%', height:136, 'aria-hidden':true});
    plan.setAttribute('shape-rendering','crispEdges');
    plan.append(element('path', {d:shell.hull, fill:'#14283c', stroke:'#87a9bf'}),
                element('path', {d:shell.ribs, stroke:'#58738e', fill:'none'}));
    for (const room of geometry.rooms) {
      const {x, y} = layout[room];
      if (room === event.room) {
        plan.append(element('path', {d:'M-6 -6H6V4H3V8H-3V4H-6ZM-4 -3V0H4V-3Z','fill-rule':'evenodd', transform:'translate('+x+' '+y+')',
          stroke:'#fff', fill:'#ffca63', 'stroke-width':1.5}));
      } else {
        plan.append(element('rect', {x:x-2, y:y-2, width:5,height:5, fill:'#b7cedd'}));
      }
    }
    container.append(plan);
    return ' · ' + event.room;
  }
  function timeline(list,events,players){
    if(window.Incident)return window.Incident.timeline(list,events,players);
    document.querySelector('.log-filter')?.remove();
    document.querySelector('.event-review')?.remove();
    if(!events.length)return;
    const filter=document.createElement('label');
    filter.className='log-filter';
    const select=document.createElement('select');
    select.add(new Option('All events',''));
    for(const type of new Set(events.map(e=>e.type||'evidence'))){
      select.add(new Option(type.replaceAll('_',' '),type));
    }
    select.onchange=()=>{
      for(const node of list.children)node.hidden=!!select.value && node.dataset.type!==select.value;
      list.scrollTop=0;
    };
    const review=document.createElement('details');
    review.className='event-review';
    review.innerHTML='<summary>Review events</summary><output></output><input type="range" aria-label="Recorded event" min="0" step="1">';
    const location=document.createElement('div');
    review.append(location);
    const scrub=review.querySelector('input');
    const caption=review.querySelector('output');
    function seek(){
      const visible=events.filter(e=>!select.value || (e.type||'evidence')===select.value);
      scrub.max=String(visible.length-1);
      const event=visible[scrub.valueAsNumber];
      const sector=showRecordedSector(location,event);
      caption.textContent=event?formatEventTime(event.t)+' · '+event.text+sector:'';
      scrub.setAttribute('aria-valuetext',caption.textContent);
    }
    scrub.value='0';
    scrub.oninput=seek;
    select.addEventListener('change',()=>{scrub.value='0';seek()});
    seek();
    list.before(review);
    filter.append('Show ',select);
    list.before(filter);
  }
  apply();
  screen(document.querySelector('.screen.active:not(.fade-out)')?.id||'screen-landing');
  return {screen,verdict,timeline};
})();
