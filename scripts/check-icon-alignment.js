const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const output = path.join(require('node:os').tmpdir(), 'parasite-ui', 'icon-review');
(async()=>{
  const browser=await chromium.launch({headless:true});
  const errors=[];
  let checked=0;
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:3000',{waitUntil:'networkidle'});
    const artwork=await page.evaluate(()=>{
      const host=document.createElement('div');
      host.style.cssText='position:fixed;left:-10000px;top:0';document.body.append(host);
      const rows=Object.entries(ICONS).map(([name,svg])=>{
        host.innerHTML=svg; const b=host.firstChild.getBBox();
        return {name,dx:b.x+b.width/2-12,dy:b.y+b.height/2-12};
      });host.remove();return rows;
    });
    for(const row of artwork)assert(Math.abs(row.dx)<=.8&&Math.abs(row.dy)<=.8,`Artwork ${row.name}: off-center ${JSON.stringify(row)}`);
    for(const width of [1024,1440,1586]) {
      await page.setViewportSize({width,height:992});
      for(const screen of ['screen-landing','screen-create','screen-lobby','screen-role','screen-game','screen-meeting','screen-voting','screen-results']) {
        await page.evaluate(screen=>showScreen(screen),screen);
        const rows=await page.evaluate(()=>{
          const nodes=document.querySelectorAll('.audio-btn,.btn-icon,.btn-copy,.chat-close,.action-picker-close,.role-hud-actions > span');
          return [...nodes].filter(n=>n.checkVisibility({checkVisibilityCSS:true})).flatMap(n=>{
            const svg=[...n.querySelectorAll('svg')].find(s=>s.checkVisibility({checkVisibilityCSS:true}));
            if(!svg)return [];
            const a=n.getBoundingClientRect(),b=svg.getBoundingClientRect(),glyph=svg.getBBox();
            const label=n.querySelector('.panel-launch-label') || (n.id==='btn-pause'?n.querySelector('span'):null);
            const text=label?.checkVisibility({checkVisibilityCSS:true})?label.getBoundingClientRect():null;
            const center=text?(Math.min(b.left,text.left)+Math.max(b.right,text.right))/2:b.x+b.width/2;
            const canonical=svg.getAttribute('viewBox')==='0 0 24 24';
            return [{name:n.id||n.getAttribute('aria-label')||n.className,dx:center-a.x-a.width/2,dy:b.y+b.height/2-a.y-a.height/2,glyphDx:canonical?glyph.x+glyph.width/2-12:0,glyphDy:canonical?glyph.y+glyph.height/2-12:0}];
          });
        });
        for(const row of rows)assert(Math.abs(row.dx)<=.75&&Math.abs(row.dy)<=.75&&Math.abs(row.glyphDx)<=.8&&Math.abs(row.glyphDy)<=.8,`${width} ${screen} ${JSON.stringify(row)}`);
        checked+=rows.length;
      }
    }
    await page.setViewportSize({width:1440,height:900});
    await page.evaluate(()=>showScreen('screen-landing'));
    await page.locator('#btn-audio-settings').click();
    assert.equal(await page.locator('#btn-audio-settings').getAttribute('aria-expanded'),'true');
    fs.mkdirSync(output,{recursive:true});
    await page.screenshot({path:path.join(output,'settings.png'),clip:{x:1000,y:20,width:420,height:350}});
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#btn-audio-settings').getAttribute('aria-expanded'),'false');
    await page.locator('#btn-mute').click();
    assert.equal(await page.locator('#btn-mute').getAttribute('aria-pressed'),'true');
    await page.locator('#btn-mute').click();
    assert.equal(await page.locator('#btn-mute').getAttribute('aria-pressed'),'false');
    await page.evaluate(()=>showScreen('screen-game'));
    await page.screenshot({path:path.join(output,'header.png'),clip:{x:0,y:0,width:1440,height:110}});
    await page.evaluate(()=>openMinigame({id:'icon-fixture',name:'Icon alignment fixture',room:'Lab',minigame:'code'}));
    await page.locator('#minigame-modal .btn-icon').click();
    assert(await page.locator('#minigame-modal').evaluate(n=>n.classList.contains('hidden')));
    await page.evaluate(()=>showScreen('screen-pause'));
    const gear=await page.locator('.settings-icon').evaluate(n=>{const b=n.getBBox();return {x:b.x+b.width/2,y:b.y+b.height/2};});
    assert.equal(gear.x,12);assert.equal(gear.y,12);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${checked} visible icon centers at 1024/1440/1586px; ${artwork.length} source glyph bounds; centered gear; settings/Escape, both mute states, modal close; no browser exceptions. Captures: ${output}`);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
