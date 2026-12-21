// Run on an isolated local server. No fabricated socket messages or role overrides.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'

async function round(browser, count, parasiteCount) {
  const contexts = await Promise.all(
    Array.from({ length: count }, () => browser.newContext({ viewport: { width: 1024, height: 768 } })),
  )
  const pages = await Promise.all(contexts.map((context) => context.newPage()))
  try {
    await Promise.all(
      pages.map(async (p) => {
        p.setDefaultTimeout(15000)
        await p.goto(url)
        await p.waitForFunction(() => socket.connected && window.RoleBriefing && !GameLoading.visible)
      }),
    )
    const [host] = pages
    const roomId = await host.evaluate(
      (parasiteCount) =>
        new Promise((resolve) => {
          socket.once('room_created', (d) => resolve(d.roomId))
          socket.emit('create_room', {
            playerName: 'Pilot 0',
            settings: { maxPlayers: 8, parasiteCount, enableRoleVariants: false },
          })
        }),
      parasiteCount,
    )
    await Promise.all(
      pages.slice(1).map((p, i) =>
        p.evaluate(
          ({ i, roomId }) =>
            new Promise((resolve) => {
              socket.once('room_joined', () => resolve())
              socket.emit('join_room', { playerName: 'Pilot ' + (i + 1), roomId })
            }),
          { i, roomId },
        ),
      ),
    )
    await host.evaluate((roomId) => {
      socket.emit('start_game', { roomId })
    }, roomId)
    await host.waitForSelector('#screen-game.active',{timeout:45000})
    const prefix=process.env.UI_SCREENSHOT_DIR
    for(const [width,height] of [[1366,768],[390,844]]) {
      await host.setViewportSize({width,height})
      for(const deck of [false,true]){
        await host.evaluate(deck=>deck?RoomExplorer.open():RoomExplorer.close(),deck)
        const measure=async()=>{
          await host.waitForTimeout(650)
          return host.evaluate(deck=>{
            const w=document.querySelector(deck?'.interior-world':'#station-map')
            const {x,y,width,height}=w.getBoundingClientRect()
            const m=new DOMMatrix(getComputedStyle(w).transform)
            const object=w.querySelector(deck?'.interior-object':'.room-cell')
            const rect=object.getBoundingClientRect()
            return [x,y,width,height,m.a,rect.x,rect.y,(innerWidth/2-x)/m.a,(innerHeight/2-y)/m.a,...Array.from(w.querySelectorAll('canvas'),c=>[c.width,c.height])]
          },deck)
        }
        const before=await measure()
        await host.evaluate(()=>toggleEvidence())
        const during=await measure()
        if(prefix)await host.screenshot({path:prefix+'/evidence-'+width+deck+'.png'})
        await host.evaluate(()=>closeEvidence())
        const after=await measure()
        assert.deepEqual(during,before)
        assert.deepEqual(after,before)
        console.log(width,deck,JSON.stringify(before))
      }
    }
  }finally{await Promise.all(contexts.map(c=>c.close()))}
}
;(async()=>{const browser=await chromium.launch();try{await round(browser,4,1)}finally{await browser.close()}})()
