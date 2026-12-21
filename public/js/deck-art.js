// The geometry is shared with the server. Decoration stays in machine-local coordinates.
window.DeckArt = (() => {
  const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
  const profiles = {
    Lab:['L–01','BIOLOGY','#367985','M-17'],
    Reactor:['R–02','FUSION','#993922','2.6 GW'],
    Security:['S–03','CONTROL','#305399','CCTV'],
    Storage:['D–04','CARGO','#90602f','BAY 04'],
    MedBay:['M–05','TRIAGE','#397367','STERILE'],
    Communications:['C–06','RELAY','#683f92','RX / TX']
  };
  function machine(kind,i) {
    switch(kind){
      case 'specimen':
        return `<rect x="15" y="12" width="170" height="72" rx="33" fill="#063543" stroke="#95fff4" stroke-width="4"/>
        <rect x="23" y="19" width="154" height="54" rx="28" fill="#147378"/>
        <g class="sample-drift"><path fill="none" stroke="#f893ad" stroke-width="3" d="M90 48Q74 20 50 43T28 38M98 45Q140 72 141 41T169 43M87 46Q52 42 54 67M104 40Q140 44 138 22"/>
        <path fill="#8c2348" d="M68 46Q80 20 106 33L125 52L95 66L84 51Z"/><ellipse cx="96" cy="44" rx="12" ry="8" fill="#ffa185"/><circle cx="98" cy="44" r="5" fill="#291126"/></g>
        <path d="M117 16L109 32L120 41L110 48L123 61M109 32L98 31L93 36M120 41L131 35" fill="none" stroke="#dcfff8" stroke-width="2"/>
        <path d="M45 26H144M32 36H66" stroke="#defaff" stroke-width="4" opacity=".55"/>
        <path d="M62 13V84M141 13V84" stroke="#94ccdf" opacity=".45" stroke-width="6"/>`;
      case 'bench':
        return `<rect x="10" y="11" width="180" height="75" rx="6" fill="#6c93a1"/>
          <rect x="16" y="16" width="75" height="65" fill="#103349"/>
          ${repeat(4,j=>`<rect x="${21+17*j}" y="28" width="11" height="43" rx="5" fill="${['#75ebdc','#ef8dad','#94aeff','#ffce8e'][j]}"/><path d="M${20+17*j} 25h13" stroke="#ddeeff" stroke-width="7"/>`)}
          <circle cx="139" cy="49" r="32" fill="#243947"/><circle cx="139" cy="49" r="23" fill="#49a9b7"/>
          <path d="M130 17L151 55L138 64L116 24Z" fill="#d5f6ff" stroke="#153346" stroke-width="3"/><circle cx="143" cy="57" r="7" fill="#152931"/>`;
      case 'core':
        return `<g transform="translate(0 0)"><circle class="core-dial" cx="100" cy="50" r="48" fill="#211320" stroke="#c48b66" stroke-width="2"/>
          ${repeat(16,j=>`<path transform="rotate(${j*22.5} 100 50)" fill="${j%2?'#c16a3d':'#ffb45c'}" d="M94 5H106L104 20H96Z"/>`)}
          <circle cx="100" cy="50" r="29" fill="#79182f" stroke="#ff993f" stroke-width="2"/>
          <circle class="turbine" cx="100" cy="50" r="24" fill="none" stroke="#ffcf5a" stroke-width="5" stroke-dasharray="11 4"/>
          <circle class="mach-light" cx="100" cy="50" r="17" fill="#ff6a27"/><circle cx="100" cy="50" r="11" fill="#fffdc6"/></g>`;
      case 'security':
        return repeat(4,j=>`<g transform="translate(${7+j*47} 12)"><rect width="44" height="68" fill="#040d1e" stroke="#4a6990" stroke-width="2"/>
          <g stroke="${j===2?'#ca883d':'#549dce'}" opacity=".85" fill="none"><path d="M4 8L14 27H30L40 8M4 59L14 41H30L40 59M14 27V41M30 27V41M5 49H39M5 18H39" stroke-width="1.6"/>
          <path d="M6 4V62M13 4V62M32 4V62M39 4V62" stroke-dasharray="1 4"/></g>
          <path class="scan-beam" d="M3 25H41" stroke="#c3e7ff" stroke-width="2"/><rect x="33" y="6" width="6" height="5" fill="#ff7463"/></g>`);
      case 'bed':
        return `<rect x="9" y="11" width="182" height="75" rx="16" fill="#b6d1dd"/>
          <rect x="16" y="19" width="46" height="57" rx="9" fill="#ecffff"/><path d="M68 12H154V85H68Z" fill="#317484"/>
          <path d="M74 17V80M144 17V80" stroke="#79b6c2" stroke-width="6"/><path d="M94 48H126M110 32V64" stroke="#e3ffff" stroke-width="9"/>
          <rect x="157" y="20" width="30" height="55" fill="#102e40"/><path transform="translate(158 27)" d="M0 21H6L9 16L13 33L17 2L21 23H28" stroke="#85ffcf" stroke-width="3" fill="none"/>`;
      case 'medical':
        return `<rect x="30" y="10" width="140" height="76" rx="10" fill="#68cdb2"/>
          <path d="M66 48H134M100 26V70" stroke="white" stroke-width="16"/>`;
      case 'cargo':
        return `<path fill="${['#ab6640','#668896','#99855b'][i%3]}" d="M9 9H191V87H9Z"/>
          <path d="M21 17L179 79M21 79L179 17" stroke="#312e35" stroke-width="9" opacity=".5"/>
          <path d="M39 5V93M161 5V93" stroke="#182435" stroke-width="18"/>
          <path d="M39 5V93M161 5V93" stroke="#ffd785" stroke-width="7" stroke-dasharray="7 3"/>
          <rect x="61" y="31" width="78" height="35" fill="#302b30"/>
          <text x="100" y="56" fill="#ffe5b1" font-size="24" text-anchor="middle">${['O₂','07','ICE','14','X-9'][i]}</text>`;
      case 'antenna':
        return `<ellipse cx="100" cy="50" rx="45" ry="45" fill="#21213f" stroke="#9784d1" stroke-width="3"/>
          ${repeat(4,j=>`<ellipse cx="100" cy="50" rx="${8+9*j}" ry="${8+9*j}" fill="none" stroke="#9583cd"/>`)}
          <g class="turbine"><path d="M100 50L127 18L141 38Z" fill="#bfabff" opacity=".5"/><path d="M100 50L145 19" stroke="#dfd7ff" stroke-width="2"/></g>
          <ellipse cx="100" cy="50" rx="8" ry="8" fill="#eee6ff"/>`;
      case 'console':
        return `<rect x="13" y="15" width="111" height="65" fill="#051928" stroke="#477080" stroke-width="3"/>
        <path transform="translate(20 24)" d="M0 24H16L28 10L37 33L45 1L58 43L68 16L79 25H96" stroke="var(--sector)" stroke-width="3" fill="none"/>
        ${repeat(9,j=>`<rect x="${136+j%3*17}" y="${19+Math.floor(j/3)*20}" width="12" height="14" fill="${j===5?'#fc8560':'#7194ac'}"/>`)}`;
      case 'battery':
        return repeat(5,j=>`<rect x="${16+j*35}" y="13" width="27" height="72" rx="7" fill="#142839"/><path stroke="var(--sector)" stroke-width="16" stroke-dasharray="9 4" d="M${29+j*35} 73V24"/>`);
      default:
        return repeat(kind==='rack'?5:3,j=>`<g transform="translate(13 ${10+j*(kind==='rack'?16:26)})"><rect width="174" height="${kind==='rack'?13:22}" fill="#0a1b2c"/><path stroke="#62819a" stroke-dasharray="3 3" stroke-width="7" d="M10 7H108"/><path class="mach-light" stroke="var(--sector)" stroke-width="5" stroke-dasharray="8 6" d="M124 7H164"/></g>`);
    }
  }

  // Fit rigid inserts with one similarity transform. Fill leftover space with
  // separate service bays instead of stretching lenses or lettering.
  function insert(kind,w,h,index,ring){
    const square=kind==='core'||kind==='antenna';
    const scale=Math.min((w-8)/(square?100:200),(h-8)/100);
    const spare=(w-scale*200)/2;
    const steel='#132338',light='#8eaabe';
    const face=`<g class="rigid-insert" transform="translate(${w/2} ${h/2}) scale(${scale}) translate(-100 -50)">
      ${window.StationInserts?.(kind,ring,index)||machine(kind,index)}
      ${kind==='bench'?repeat(4,j=>`<path stroke="#efffff" d="M${23+j*17} 39v16m3 7v3"/>`):''}
      ${kind==='specimen'?repeat(9,j=>`<rect class="mach-light" x="${32+15*j}" y="${28+j*17%36}" width="3" height="3" fill="#c5fff4"/>`):''}
      ${kind==='bed'?'<path d="M21 21H54V26H21ZM82 64H137V72H82Z" fill="#9ad5e2" opacity=".45"/>':''}
    </g>`;
    if(square)return face+repeat(4,j=>`<g transform="translate(${j%2?w-21:10} ${j>1?h-22:10})"><rect width="12" height="12" fill="${steel}"/><rect x="3" y="3" width="6" height="6" fill="${light}"/></g>`);
    if(spare>22){
      const size=spare-12;
      return face+repeat(2,j=>`<g transform="translate(${j?w-spare+4:8} 10)">
        <rect width="${size}" height="${h-20}" fill="${steel}" stroke="${light}" stroke-width="2"/>
        ${repeat(Math.floor((h-41)/6),k=>`<rect x="5" y="${5+k*6}" width="${size-10}" height="3" fill="${k%4?'#345677':'#5686a6'}"/>`)}
        <path stroke="var(--sector)" stroke-width="4" stroke-dasharray="4 3" d="M4 ${h-28}h${size-8}"/>
      </g>`);
    }
    const gap=(h-100*scale)/2;
    return face+(gap>=13?repeat(2,j=>`<g transform="translate(8 ${j?h-gap:7})">
      <rect width="${w-16}" height="${gap-7}" fill="${steel}"/>
      <path d="M5 3h${w-26}" stroke="${light}" stroke-width="3" stroke-dasharray="2 5"/>
    </g>`):'');
  }
  function draw(scene,id,zone){
    const [code,label,color,note]=profiles[scene.room];
    const grid=scene.ring?80:60;
    const core=scene.room==='Reactor';
    const pipes=core?'M186 499H464L615 348H777L928 499H1206M273 197H441L597 348M1119 197H951L795 348':
      'M93 202V104H438L517 183H870L949 104H1299V202M93 494V592H529L559 562H833L863 592H1299V494';
    const hull=repeat(2,i=>`<g transform="translate(0 ${i?696:0}) scale(1 ${i?-1:1})">
      ${repeat(12,j=>`<path fill="#25384f" stroke="#52677b" stroke-width="2" d="M${120+j*97} 37h76l12 13v16h-89Z"/><path stroke="${j%3?'#091222':'var(--sector)'}" stroke-width="6" d="M${132+j*97} 53h54"/>`)}
      <path d="M142 79H411M981 79H1250" stroke="var(--sector)" stroke-width="5" stroke-dasharray="19 6"/></g>`);
    return `<defs>
      <pattern id="${id}-tile" width="${grid}" height="${grid}" patternUnits="userSpaceOnUse">
        <path d="M0 0H${grid}V${grid}H0Z" stroke="#030a17" stroke-width="3" fill="#233245"/>
        <path d="M3 3h${grid-6}M3 3v${grid-6}M9 11h3M${grid-12} ${grid-11}h3" stroke="#587080" stroke-width="2" opacity=".5"/>
      </pattern>
      <radialGradient id="${id}-aura"><stop stop-color="var(--sector)" stop-opacity=".29"/><stop offset="1" stop-color="var(--sector)" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-steel" x2="0" y2="1"><stop stop-color="#607a95"/><stop offset=".3" stop-color="#3b536e"/><stop offset="1" stop-color="#192637"/></linearGradient>
      <clipPath id="${id}-clip"><path d="${zone}"/></clipPath></defs>
      <g class="deck-illustration" font-family="monospace" font-weight="bold" pointer-events="none">
      <g clip-path="url(#${id}-clip)">
        <path d="${zone}" fill="url(#${id}-tile)"/>
        <path d="${zone}" fill="${color}" opacity=".18" stroke="#000" stroke-width="56"/>
        <path d="${pipes}" stroke="#08131f" stroke-width="19" fill="none"/>
        <path d="${pipes}" stroke="${color}" stroke-width="10" fill="none"/>
        <path d="${pipes}" stroke="#c5d7ec" stroke-dasharray="4 37" stroke-width="13" opacity=".54" fill="none"/>
        <g fill="none" stroke="var(--sector)" opacity=".43"><path d="M56 300H476M916 300H1336M56 396H476M916 396H1336" stroke-width="3" stroke-dasharray="14 8"/>
          <circle cx="696" cy="348" r="140" stroke-width="6" stroke-dasharray="32 5 6 4"/>
          <path d="M74 284H132M1260 284H1318M74 412H132M1260 412H1318" stroke-width="10"/></g>
        <g fill="var(--sector)" opacity=".53"><text x="110" y="273" font-size="27">${code} / ${label}</text><text x="1276" y="441" text-anchor="end" font-size="22">${note}</text></g>
        ${scene.equipment.map(({kind,x,y,w,h},i)=>`<g transform="translate(${x} ${y})">
          <ellipse class="deck-glow" cx="${w/2}" cy="${h/2}" rx="${w*.94}" ry="${h*1.35}" fill="url(#${id}-aura)"/>
          <rect x="1" y="9" width="${w-2}" height="${h}" rx="6" fill="#061327"/>
          <path fill="#35465b" d="M5 ${h}h${w-10}v6H5Z"/>
          ${repeat(2,j=>`<g transform="translate(${j?w-35:11} ${h-1})"><path fill="#637687" d="M0 0h24v10H0Z"/><path fill="#162435" d="M4 3h16v6H4Z"/><path stroke="#b6c1ca" stroke-width="2" d="M7 5h10"/></g>`)}
          <path d="M${w/2-22} ${h+3}h44" stroke="#0a1120" stroke-width="6" stroke-dasharray="3 2"/>
          <rect width="${w}" height="${h}" rx="9" fill="url(#${id}-steel)" stroke="#091323" stroke-width="5"/>
          <path stroke="#92acbb" stroke-width="3" d="M9 4H${w-9}"/>
          ${insert(kind,w,h,i,scene.ring)}
          <path stroke="var(--sector)" stroke-width="4" d="M12 ${h-4}h21m5 0h9"/>
          ${repeat(2,j=>`<g transform="translate(${j?w-16:4} 1)"><path fill="#192943" d="M0 0h12v10H0Z"/><path fill="#788faa" d="M1 1h10v6H1Z"/><path fill="#102037" d="M4 2h4v4H4Z"/></g>`)}
          <circle class="mach-light" cx="${w-11}" cy="${h-6}" r="3" fill="#fff6af"/>
        </g>`).join('')}
      </g>${hull}</g>`;
  }
  // Fixed hull details are built once. Routes remain separate, interactive layers.
  const hulls=[false,true].map(ring=>{
    const solar=repeat(2,i=>`<g transform="translate(${i?100:0} 0) scale(${i?-1:1} 1)">
      <path d="M0 34H7V66H0Z" fill="#102440" stroke="#547698" stroke-width=".2"/>
      <path d="M0 36H6M0 64H6M0 50H6" stroke="#839bab" stroke-width=".5"/>
      <path d="M.5 38H6M.5 62H6" stroke="#4460a7" stroke-width="3" stroke-dasharray=".7 .24"/>
      <path d="M3 41V47M3 53V59" stroke="#7ab6d2" stroke-width="4" stroke-dasharray=".25 .75"/>
    </g>`);
    const edge=StationMapGeometry.shells[ring?'outpost_ring':'station_core'].hull;
    return `<g class="station-exterior" fill="none" pointer-events="none">
      <path d="${edge}" stroke="#38506b" stroke-width="2" stroke-dasharray="2 .5"/>
      <path d="${edge}" stroke="#08101f" stroke-width="1.25"/>
      <path d="${edge}" stroke="var(--accent)" stroke-width=".38" stroke-dasharray=".5 .24 .5 4.5"/>
      ${ring?'':solar}
    </g>`;
  });
  return {draw,hull:ring=>hulls[Number(ring)]};
})();
