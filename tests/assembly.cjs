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
    const out = process.env.UI_SCREENSHOT_DIR
    const capture = async name => {
      if(out) await p.screenshot({path:out+'/'+name+'.png'})
    }
    await p.getByRole('button',{name:'Hall',exact:true}).click()
    await p.keyboard.press('ArrowUp')
    await p.waitForFunction(()=>document.querySelector('.assembly-self')?.style.gridArea.startsWith('1 / 1'))
    await capture('assembly')
    await p.getByRole('button',{name:'Roster',exact:true}).click()
    await p.click('#btn-start-round')
    await p.waitForSelector('.map-key',{timeout:30000})
    await p.evaluate(()=>RoomExplorer.open())
    await p.waitForTimeout(800)
    let seq=0
    const frames=async n=>{
      if(!out)return
      for(let i=0;i<n;i++)await p.screenshot({path:out+'/'+String(seq++).padStart(3,'0')+'.jpg',quality:82})
    }
    await frames(6)
    await p.keyboard.press('q')
    await p.waitForSelector('#evidence-overlay.is-open')
    await frames(8)
    await p.getByTitle('Cycle evidence panel size').click()
    await frames(6)
    await p.click('#open-notes')
    await p.selectOption('#field-notes select',{index:1})
    await p.getByRole('button',{name:'Theory',exact:true}).click()
    assert.match(await p.inputValue('#field-notes textarea'),/Theory.*Pulsar/)
    await frames(7)
    await p.keyboard.press('Escape')
    await p.click('#btn-close-evidence')
    await frames(6)
    await p.keyboard.press('c')
    await p.selectOption('#radio-insert',{index:1})
    assert.equal(await p.inputValue('#chat-input'),'Where are you?')
    await p.fill('#chat-input','سلام Lab ۱۲')
    await p.locator('#chat-input').dispatchEvent('keydown',{key:'Enter',isComposing:true})
    assert.equal(await p.inputValue('#chat-input'),'سلام Lab ۱۲')
    await frames(7)
    await p.keyboard.press('Escape')
    await p.waitForTimeout(400)
    await p.evaluate(()=>{
      window.mock={connected:true,mapping:'standard',index:0,axes:[0,0],buttons:Array.from({length:16},()=>({pressed:false}))}
      Object.defineProperty(navigator,'getGamepads',{value:()=>[window.mock]})
      window.dispatchEvent(new Event('gamepadconnected'))
    })
    await p.waitForTimeout(300)
    await p.evaluate(()=>window.mock.buttons[3].pressed=true)
    await p.waitForSelector('#mission-actions[open]')
    await p.evaluate(()=>{window.mock.connected=false;window.dispatchEvent(new Event('gamepaddisconnected'))})
    assert.deepEqual(errors,[])
    console.log('PASS lobby movement, notes, mixed-script draft and simulated controller menu')
  }finally{for(const s of peers)s.disconnect();await b.close()}
})()
