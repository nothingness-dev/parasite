// A suit is a four-digit recipe. Body colour comes from the public crew index.
window.Suits = (() => {
  const slots = {
    Helmet:['Survey','Rivet','Rescue','Pathfinder','Foundry','Twin fin'],
    Visor:['Ice','Mirror','Solar','Cobalt','Fracture','Guard'],
    Pack:['Oxygen','Sample case','Utility','Cell','Relay'],
    Mark:['Signal','Bars','Orbit','Chevron','Cross','07']
  };
  const shells = [
    'M10 11V8H14V6H26V8H30V11',
    'M7 14V8H12V5H28V8H33V14H29V10H11V14Z',
    'M11 10V5H29V10Z',
    'M7 12V5H10V9H28V4H31V12Z',
    'M6 12V9H11V6H14V4H26V6H29V9H34V12Z',
    'M8 13V2L17 9H23L32 2V13Z'
  ];
  const packs = [
    'M4 21H10V35H4ZM30 21H36V35H30Z',
    'M2 18H9V31H2ZM30 23H38V35H30Z',
    'M4 29H11V37H4ZM29 29H36V37H29Z',
    'M3 16H9V34H3ZM31 16H37V34H31Z',
    'M4 18H11V35H4ZM4 18V5H6V18M32 21H37V33H32Z'
  ];
  const patches = ['M17 31H23','M17 30H23M17 33H23','M18 30H22V33H18Z','M16 30L20 33L24 30','M17 31H23M20 28V34','M16 29H19V33H16ZM21 29H24L22 34'];
  const glass=['#78e9f6','#e2ebff','#ffc051','#649aff','#95f3d7','#ddadff'];
  const valid = value => typeof value === 'string' && /^[0-5][0-5][0-4][0-5]$/.test(value);
  let look = '0000';
  try {
    const saved = localStorage.getItem('parasite_suit');
    if (valid(saved)) look = saved;
  } catch {}
  function draw(color, recipe) {
    const [helm,lens,pack,mark] = (valid(recipe) ? recipe : '0000').split('').map(Number);
    return `<svg class="flight-suit" viewBox="0 0 40 50" style="--crew-color:${color}" aria-hidden="true">
      <ellipse cx="20" cy="46" rx="17" ry="3" fill="#020612" opacity=".64"/>
      <g stroke="#060e1f" stroke-width="1.6" fill="var(--crew-color)" stroke-linejoin="round">
        <path fill="#587691" d="${packs[pack]}"/>
        <path stroke="${pack===3?'#99ffce':'#adc9de'}" d="M5 24V28M35 24V28"/>
        <g class="boot-left"><path d="M11 34H19V46H8V42H11Z"/><path d="M10 42H19M12 39H16"/></g>
        <g class="boot-right"><path d="M21 34H29V42H32V46H21Z"/><path d="M21 42H30M24 39H28"/></g>
        <g class="suit-upper">
          <path d="M9 23H31L36 34L30 37L27 31V38H13V31L10 37L4 34Z"/>
          <path d="M7 30L12 32M28 32L33 30M13 36H27" stroke-width="3"/>
          <path d="M6 16L10 9H30L34 16V23L29 27H11L6 23Z"/>
          <path fill="#233954" d="M9 15L13 12H28L32 15V22L27 24H13L9 21Z"/>
          <path fill="${glass[lens]}" stroke="none" d="M12 15H30V20H27V22H16V20H12Z"/>
          <path d="M12 15H30V19L16 22H12Z" fill="#0b2354" opacity=".5" stroke="none"/>
          <path d="M13 16H21L18 18H13Z" fill="#fff" stroke="none"/>
          <path d="${shells[helm]}" fill="${helm===4?'#ffbb55':helm===2?'#fff':'var(--crew-color)'}"/>
          ${helm===2?'<path stroke="#cc2551" d="M20 6V10M18 8H22"/>':''}
          ${lens===4?'<path d="M26 14L23 18L26 19L24 22M23 18L20 17" stroke-width="1"/>':''}
          ${lens===5?'<path d="M15 14V22M21 14V22M27 14V22"/>':''}
          <path d="M6 17H9V22H6ZM31 17H34V22H31ZM15 28H25V35H15Z" fill="#172537"/>
          <path stroke="#fff" d="${patches[mark]}" fill="none" stroke-width="1.3"/>
          <path stroke="#fff" opacity=".7" d="M12 10H17M8 27L11 28M29 28L32 27"/>
          <g class="helmet-back">
            <path d="M9 13L13 10H27L31 13V22L26 25H14L9 22Z" fill="var(--crew-color)"/>
            <path d="M12 16H28M13 20H27" stroke="#254260" stroke-width="2"/>
            <path d="M12 26H28V37H12Z" fill="#405d75"/>
            <path d="M15 29H25M15 33H21" stroke="#85efd9"/>
          </g>
          <g class="helmet-side">
            <path d="M7 13L12 10H20V24H11L7 21Z" fill="var(--crew-color)"/>
            <rect x="10" y="14" width="7" height="7" fill="#436079"/>
            <path d="M7 24H14V35H5V26Z" fill="#445b75"/>
          </g>
        </g>
      </g></svg>`;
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
      <p>Crew color is assigned on boarding.</p>
      <div><button class="btn btn-ghost" value="cancel">Cancel</button>
      <button class="btn btn-primary" value="save">Equip suit</button></div></form>`;
    document.body.append(dialog);
    const controls=Array.from(dialog.querySelectorAll('select'));
    const recipe=()=>controls.map(c=>c.value).join('');
    const preview=()=>dialog.querySelector('.turntable').innerHTML=draw('#6cebd6',recipe());
    dialog.addEventListener('change',preview);
    const launcher=document.createElement('button');
    launcher.type='button';
    launcher.className='locker-launch';
    launcher.setAttribute('aria-haspopup','dialog');
    const label=()=>launcher.innerHTML=draw('#6cebd6',look)+'Suit';
    launcher.onclick=()=>{
      controls.forEach((control,i)=>control.value=look[i]);
      dialog.returnValue='';
      preview();
      dialog.showModal();
    };
    dialog.onclose=()=>{
      if(dialog.returnValue!=='save'||!valid(recipe()))return;
      look=recipe();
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
