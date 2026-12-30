import { element } from '../game'

// Only offer messages already rendered in the current channel. Clear choices on close.
export function installRadio() {
  const panel = element<HTMLDialogElement>('chat-panel')
  const input = element<HTMLInputElement>('chat-input')
  const menu = document.createElement('select')
  menu.id = 'radio-insert'
  menu.ariaLabel = 'Add a phrase or quote to draft'
  const reset = () => menu.replaceChildren(new Option('Draft…', ''))
  reset()
  const refresh = () => {
    reset()
    for (const phrase of ['Where are you?', 'Need help.', 'On my way.', 'What did you see?'])
      menu.add(new Option(phrase, phrase))
    const recent = panel.querySelectorAll<HTMLElement>('.chat-bubble:not(.is-pending) .chat-text')
    for (const message of Array.from(recent).slice(-5).reverse()) {
      const sender = message.closest('.chat-msg')?.querySelector('.chat-name')?.textContent
      const quote = (sender || 'Crew') + ' “' + message.textContent + '”'
      menu.add(new Option(quote, quote))
    }
  }
  menu.onchange = () => {
    if (!input.disabled && menu.value) {
      input.value = (input.value + (input.value ? ' ' : '') + menu.value).slice(0,input.maxLength)
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.focus()
    }
    menu.selectedIndex = 0
  }
  panel.addEventListener('close',reset)
  new MutationObserver(() => panel.open ? refresh() : reset())
    .observe(element('chat-messages'), { childList:true, subtree:true })
  new MutationObserver(() => panel.open ? refresh() : reset()).observe(panel,{attributeFilter:['open']})
  const meta = panel.querySelector('.chat-channel-meta')
  if (meta) meta.append(menu)
  else element('chat-title').after(menu)
}
