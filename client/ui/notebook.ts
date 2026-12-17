import { button, element } from '../game'

// Notes belong to this page and this match. Never write them to session snapshots.
export function installNotebook() {
  const editor = document.createElement('dialog')
  editor.className = 'ship-dialog'
  editor.id = 'field-notes'
  editor.setAttribute('aria-labelledby', 'notes-title')
  editor.innerHTML = `<h2 id="notes-title">Private notes</h2>
    <p>Only on this tab. Cleared on reload, exit or round end.</p>
    <label>What you saw, heard or inferred<textarea maxlength="1200" rows="6"></textarea></label>
    <section></section>`
  editor.addEventListener('keydown', (e) => e.stopPropagation())
  const pad = editor.querySelector('textarea')!
  const row = editor.querySelector('section')!
  for (const kind of ['Saw', 'Heard', 'Theory']) {
    row.append(
      button(kind, () => {
        const prefix = (pad.value ? '\n' : '') + kind + ' · ' + G.currentRoom + ' — '
        if (pad.value.length + prefix.length <= pad.maxLength) pad.value += prefix
        pad.focus()
      }),
    )
  }
  row.append(button('Done', () => editor.close()))
  document.body.append(editor)
  const notes = button('Notes', () => {
    editor.showModal()
    pad.focus()
  })
  notes.id = 'open-notes'
  element('clue-feed-list').after(notes)
  function clear() {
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
