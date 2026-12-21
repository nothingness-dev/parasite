import { button, element } from '../game'

// Notes belong to this page and this match. Never write them to session snapshots.
export function installNotebook() {
  const editor = document.createElement('dialog')
  editor.className = 'ship-dialog'
  editor.id = 'field-notes'
  editor.setAttribute('aria-labelledby', 'notes-title')
  editor.innerHTML = `<h2 id="notes-title">Private notes</h2>
    <p>Notes and stars stay in this tab until reload, exit or round end. The log holds the latest 100 observations.</p>
    <label>Person of interest<select></select></label><label>What you saw, heard or inferred<textarea dir="auto" maxlength="1200" rows="6"></textarea></label>
    <section></section>`
  editor.addEventListener('keydown', (e) => e.stopPropagation())
  const pad = editor.querySelector('textarea')!
  const person = editor.querySelector('select')!
  const row = editor.querySelector('section')!
  for (const kind of ['Saw', 'Heard', 'Theory']) {
    row.append(
      button(kind, () => {
        const name = person.value ? person.selectedOptions[0].text + ' · ' : ''
        const prefix = (pad.value ? '\n' : '') + kind + ' · ' + name + G.currentRoom + ' — '
        if (pad.value.length + prefix.length <= pad.maxLength) pad.value += prefix
        pad.focus()
      }),
    )
  }
  row.append(button('Done', () => editor.close()))
  document.body.append(editor)
  const notes = button('Notes', () => {
    const previous = person.value
    person.replaceChildren(new Option('No selection', ''))
    for (const [i, player] of G.players.entries()) {
      person.add(new Option(player.name + ' · ' + (i + 1), player.id, false, player.id === previous))
    }
    editor.showModal()
    pad.focus()
  })
  notes.id = 'open-notes'
  element('clue-feed-list').after(notes)
  function clear() {
    person.replaceChildren()
    pad.value = ''
    editor.close()
  }
  socket.on('game_over', clear)
  socket.on('phase_changed', () => editor.close())
  const reset = new MutationObserver(() => {
    if (
      ['screen-landing', 'screen-lobby', 'screen-gameover'].some((id) =>
        document.getElementById(id)?.classList.contains('active'),
      )
    )
      clear()
  })
  for (const id of ['screen-landing', 'screen-lobby', 'screen-gameover']) {
    const node = document.getElementById(id)
    if (node) reset.observe(node, { attributes: true, attributeFilter: ['class'] })
  }
}
