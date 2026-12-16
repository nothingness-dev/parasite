const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
    await page.goto(process.env.TEST_SERVER_URL || 'http://localhost:3000');
    await page.waitForFunction(()=>socket.connected);
    await page.evaluate(()=>openMinigame({id:'wires',minigame:'wires'}));
    const left=page.locator('#left-col button').first();
    const right=page.locator('#right-col [data-color="'+await left.getAttribute('data-color')+'"]');
    await left.click();
    await right.click();
    for(const width of [1366,320,768]){
      await page.setViewportSize({width,height:750});
      await page.waitForTimeout(160);
      const delta=await page.evaluate(()=>{
        const path=document.querySelector('.wire-connection');
        const end=path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM());
        const target=document.querySelector('#right-col .connected').getBoundingClientRect();
        return Math.hypot(end.x-target.left,end.y-target.top-target.height/2);
      });
      assert.ok(delta<3, 'Wire missed its socket by '+delta+'px at '+width);
    }
    console.log('PASS wire anchors track desktop, phone and tablet widths');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
