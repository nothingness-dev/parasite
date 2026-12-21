const { chromium } = require('playwright')
const { io } = require('socket.io-client')
const assert = require('node:assert/strict')
const url = process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000'
;(async () => {
  const b = await chromium.launch()
  const peers = []
  const errors = []
  const p = await b.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.setDefaultTimeout(7000)
  try {
    await p.goto(url)
    await p.click('#screen-landing .btn-primary')
    await p.fill('#create-name', 'Pulsar')
    await p.click('#btn-create-room')
    await p.waitForSelector('#screen-lobby.active')
    const roomId = await p.innerText('#lobby-room-code')
    for (let i = 0; i < 3; i++) {
      const s = io(url, { transports: ['websocket'] })
      peers.push(s)
      await new Promise((ok, no) => {
        s.once('room_joined', ok)
        s.once('error', no)
        s.emit('join_room', { roomId, playerName: ['Atlas', 'Kepler', 'Helix'][i] })
      })
    }
    await p.click('#btn-start-round')
    await p.waitForSelector('.map-key', { timeout: 14000 })
    await p.waitForFunction(() => G.roomPlayers.Lab?.length === 4)
    await p.evaluate(()=>{
      window.framesMs=[]
      let last
      function measure(t){
        if(last)window.framesMs.push(t-last)
        last=t
        if(window.framesMs)requestAnimationFrame(measure)
      }
      requestAnimationFrame(measure)
    })
    for(let i=0;i<5;i++){
      for(const key of ['w','d','s','a']){
        await p.keyboard.down(key)
        await p.waitForTimeout(540)
        await p.keyboard.up(key)
        await p.waitForTimeout(210)
      }
    }
    const samples=await p.evaluate(()=>window.framesMs.sort((a,b)=>a-b))
    console.log('samples, median, p95',samples.length,samples[Math.floor(samples.length*.5)],samples[Math.floor(samples.length*.95)])
    assert.deepEqual(errors,[])
  }finally{for(const peer of peers)peer.disconnect();await b.close()}
})()
