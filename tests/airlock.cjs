// Run against an isolated, built game server. The preview never creates a match.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { chromium } = require('playwright')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
const output = process.env.UI_SCREENSHOT_DIR
if (output) fs.mkdirSync(output, {recursive:true})

async function check() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(8000)
    await page.goto(url)
    await page.waitForFunction(() => socket.connected && !GameLoading.visible)
    const shot = async name => {
      if (output) await page.screenshot({path: output + '/' + name + '.png'})
    }
    const begin = async (mode, mapId, compact=false) => page.evaluate(({mode,mapId,compact}) => {
      GameLoading.end()
      GameLoading.begin(mode, {
        delay: 0, roomCode: 'SECRET', mapId, compact,
        recovery: { label: 'Return to menu', delay: 0, run: () => GameLoading.end(mode) },
      })
    }, {mode,mapId,compact})
    await page.evaluate(() => {
      const a = GameLoading.begin('create')
      GameLoading.end(a)
      const b = GameLoading.begin('create', {delay:0})
      GameLoading.end(a)
      if (!GameLoading.visible) throw Error('Old completion hid a newer request')
      GameLoading.end(b)
    })
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => GameLoading.visible),false)
    const sizes = [[320,568],[360,800],[390,844],[430,932],[640,360],[844,390],
      [768,1024],[1024,768],[1366,768],[1440,900],[1918,838],[1920,1080],[2560,1440],[3440,1440]]
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height})
      await begin('restore','station_core')
      await page.waitForSelector('.airlock-recovery')
      await page.keyboard.press('Shift+Tab')
      const box = await page.evaluate(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect()
        const a = rect('.airlock-recovery'), b = rect('.airlock-status'), c = rect('.isolation-bay')
        const scene = document.getElementById('reconnecting-overlay')
        return {
          private: !scene.textContent.includes('SECRET'),
          aligned: Math.abs(c.width/c.height - 1280/420) < .01,
          fits: a.left>=0 && a.right<=innerWidth && a.top>=b.bottom && a.bottom<=innerHeight,
          inert: document.getElementById('application').inert,
          trapped: document.activeElement.matches('.airlock-recovery'),
          still: scene.getAnimations({subtree:true}).length===0,
        }
      })
      assert(Object.values(box).every(Boolean), width+' '+JSON.stringify(box))
      if ([320,390,640,1366,1918].includes(width)) await shot('recovery-'+width)
      await page.keyboard.press('Enter')
      assert.equal(await page.evaluate(() => GameLoading.visible),false)
    }
    await page.setViewportSize({width:390,height:844})
    await begin('connection')
    await page.evaluate(()=>document.documentElement.style.fontSize='200%')
    await page.locator('.airlock-recovery').click()
    await page.evaluate(()=>document.documentElement.style.fontSize='')
    await begin('restore',undefined,true)
    assert(!await page.locator('.airlock-figure').isVisible())
    await page.evaluate(()=>{
      GameLoading.end()
      for(let i=0;i<30;i++){
        GameLoading.begin('join',{delay:0})
        GameLoading.end()
      }
    })
    await page.waitForTimeout(200)
    assert.equal(await page.locator('.isolation-bay').count(),1)
    assert.equal(await page.evaluate(()=>document.querySelector('#application').inert),false)
    console.log('PASS request ownership, focus, privacy, 30 cycles, 14 viewports, reduced motion')
    await page.emulateMedia({reducedMotion:'no-preference'})
    await page.setViewportSize({width:1918,height:838})
    await page.evaluate(()=>{
      document.documentElement.dataset.moving='on'
      GameLoading.begin('create',{delay:0,mapId:'outpost_ring'})
      document.getElementById('reconnecting-overlay').dataset.incident='echo'
    })
    await page.waitForTimeout(1100)
    await shot('scan')
    await page.waitForTimeout(1100)
    await shot('reflection')
    await page.waitForTimeout(2200)
    assert.match(await page.innerText('#airlock-detail'),/Still waiting/)
    await page.evaluate(()=>GameLoading.end())
    await page.setViewportSize({width:390,height:844})
    await page.evaluate(()=>GameLoading.begin('join',{delay:0}))
    await page.waitForTimeout(750)
    await shot('portrait')
    await page.evaluate(()=>GameLoading.end())
    assert.deepEqual(errors,[])
    console.log('PASS slow response and animated preview')
  } finally { await browser.close() }
}
check().catch(e=>{console.error(e);process.exitCode=1})
