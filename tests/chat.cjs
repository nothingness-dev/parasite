const assert = require('node:assert/strict')
const { chromium } = require('playwright')

// Delay only the event delivery in this isolated UI fixture. No room is joined.
async function check() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(process.env.TEST_SERVER_URL || 'http://127.0.0.1:3000')
    await page.waitForFunction(() => socket.connected && !loading.visible)
    const result = await page.evaluate(async () => {
      Object.assign(G, {
        roomId: 'FIXTUR',
        playerId: 'owner',
        playerName: 'Nova',
        phase: 'gameplay',
        isAlive: true,
      })
      const input = document.querySelector('#chat-input')
      const outgoing = []
      const emit = socket.emit.bind(socket)
      socket.emit = (name, data) => {
        if (['chat_message', 'dead_chat_message'].includes(name)) {
          outgoing.push({ name, data })
          return socket
        }
        return emit(name, data)
      }
      const history = []
      for (const delay of [0, 100, 250, 65]) {
        const switchTo = (alive) => {
          G.isAlive = alive
          updateChatConnectionState()
        }
        switchTo(true)
        input.value = 'Crew ' + delay
        sendChat()
        const crew = outgoing.at(-1)
        switchTo(false)
        const blank = input.value
        input.value = 'Ghost ' + delay
        sendChat()
        const ghost = outgoing.at(-1)
        await new Promise((resolve) => setTimeout(resolve, delay))
        for (const onAck of socket.listeners('chat_delivered')) onAck(crew.data)
        const isolated = pendingChatMessage?.id === ghost.data.clientMessageId
        for (const onAck of socket.listeners('chat_delivered')) onAck(ghost.data)
        input.value = 'Ghost draft'
        switchTo(true)
        const recovered = input.value
        switchTo(false)
        history.push([crew.name, ghost.name, blank, isolated, recovered, input.value])
        input.value = ''
      }
      return { history, count: outgoing.length }
    })
    assert.equal(result.count, 8)
    assert.deepEqual(
      result.history,
      [0, 100, 250, 65].map((delay) => [
        'chat_message',
        'dead_chat_message',
        '',
        true,
        'Crew ' + delay,
        'Ghost draft',
      ]),
    )
    console.log('PASS delayed acknowledgements preserve crew and ghost drafts without forwarding')
  } finally {
    await browser.close()
  }
}
check().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
