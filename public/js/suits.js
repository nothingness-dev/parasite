// A suit is a four-digit recipe. Body colour comes from the public crew index.
window.Suits = (() => {
  const slots = {
    Helmet:['Survey','Rivet','Rescue','Pathfinder','Foundry','Twin fin'],
    Visor:['Ice','Mirror','Solar','Cobalt','Fracture','Guard'],
    Pack:['Oxygen','Sample case','Utility','Cell','Relay'],
    Mark:['Signal','Bars','Orbit','Chevron','Cross','07']
  };
  const valid = value => typeof value === 'string' && /^[0-5][0-5][0-4][0-5]$/.test(value);
  let look = '0000';
  try {
    const saved = localStorage.getItem('parasite_suit');
    if (valid(saved)) look = saved;
  } catch {}
  function draw(color, recipe) {
    return window.crewSprite?.(color,valid(recipe)?recipe:'0000') || '';
  }
  function mount(){
    const dialog=document.createElement('dialog');
    dialog.id='suit-locker';
    dialog.addEventListener('keydown',event=>event.stopPropagation());
    dialog.setAttribute('aria-labelledby','suit-label');
    dialog.innerHTML=`<form method="dialog">
      <div class="station-line">FLIGHT DECK / 07</div><h2 id="suit-label">Suit locker</h2>
      <div class="turntable"></div>
      ${Object.entries(slots).map(([name,items])=>`<label>${name}<select>${items.map((item,i)=>`<option value="${i}">${item}</option>`).join('')}</select></label>`).join('')}
      <div class="locker-slots"><label>Preset<select id="suit-preset"><option>1</option><option>2</option><option>3</option></select></label>
      <button type="button" class="btn" id="store-kit">Store</button>
      <button type="button" class="btn" id="recall-kit">Recall</button></div>
      <output role="status"></output><p>Crew color is assigned on boarding.</p>
      <div><button class="btn btn-ghost" value="cancel">Cancel</button>
      <button class="btn btn-primary" value="save">Equip suit</button></div></form>`;
    document.body.append(dialog);
    const controls=Array.from(dialog.querySelectorAll('select:not(#suit-preset)'));
    const recipe=()=>controls.map(c=>c.value).join('');
    const preview=()=>{
      const sprite=draw('#6cebd6',recipe());
      dialog.querySelector('.turntable').innerHTML=sprite+'<span class="deck-scale">'+sprite+'</span>';
    };
    const slot=()=> 'parasite_kit_'+dialog.querySelector('#suit-preset').value;
    const notice=dialog.querySelector('output');
    dialog.querySelector('#store-kit').onclick=()=>{
      try{localStorage.setItem(slot(),recipe());notice.textContent='Preset stored.'}
      catch{notice.textContent='Storage unavailable.'}
    };
    dialog.querySelector('#recall-kit').onclick=()=>{
      try{
        const saved=localStorage.getItem(slot());
        if(!valid(saved)){notice.textContent='Empty preset.';return;}
        controls.forEach((c,i)=>c.value=saved[i]);preview();notice.textContent='Preview loaded.';
      }catch{notice.textContent='Storage unavailable.'}
    };
    dialog.addEventListener('change',preview);
    const launcher=document.createElement('button');
    launcher.type='button';
    launcher.className='locker-launch';
    launcher.setAttribute('aria-haspopup','dialog');
    const label=()=>launcher.innerHTML=draw('#6cebd6',look)+'Suit';
    document.addEventListener('crew-sprite-ready',label,{once:true});
    launcher.onclick=()=>{
      notice.textContent='';
      controls.forEach((control,i)=>control.value=look[i]);
      dialog.returnValue='';
      preview();
      dialog.showModal();
    };
    dialog.onclose=()=>{
      if(dialog.returnValue!=='save'||!valid(recipe()))return;
      look=recipe();
      if(document.querySelector('#screen-lobby.active')&&socket.connected)socket.emit('assembly_suit',{roomId:G.roomId,playerId:G.playerId,look});
      try{localStorage.setItem('parasite_suit',look)}catch{}
      label();
      sfx('toggle');
    };
    label();
    document.querySelector('#landing-audio .link-state').after(launcher);
  }
  mount();
  return {draw, get look(){return look}};
})();
