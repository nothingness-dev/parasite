const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({reducedMotion:'reduce'});
    await page.goto(process.env.TEST_SERVER_URL || 'http://localhost:3000');
    await page.waitForFunction(()=>socket.connected);
    await page.evaluate(()=>{
      window.completeTaskSuccess=()=>{window.finished=true};
      openMinigame({id:'reboot',minigame:'reboot'});
    });
    assert(await page.isDisabled('#hold-btn'));
    for(const name of ['AUX','BUS','CPU'])await page.locator('.breaker').getByText(name).click();
    await page.focus('#hold-btn');
    await page.keyboard.down('Space');
    await page.waitForTimeout(180);
    await page.keyboard.press('Tab');
    await page.keyboard.up('Space');
    await page.waitForTimeout(3050);
    assert.equal(await page.evaluate(()=>!!window.finished),false,'An unfocused control completed after key release');
    console.log('PASS keyboard hold cancels on focus loss');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
