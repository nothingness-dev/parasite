import { roles, type Role } from '../roles/catalog'
import { button, element } from '../game'

// This local exercise has no dependency on the network session.
export function installRoleDrill() {
  const box = document.createElement('dialog')
  box.className = 'ship-dialog'
  box.id = 'role-practice'
  box.setAttribute('aria-label', 'Role practice')
  const title = document.createElement('h2')
  const prompt = document.createElement('p')
  prompt.role = 'status'
  const choices = document.createElement('section')
  box.append(title, prompt, choices, button('Back to training', () => box.close()))
  document.body.append(box)
  const order = Object.keys(roles) as Role[]
  function show(index: number) {
    choices.replaceChildren()
    const role = order[index]
    title.textContent = role ? 'Atlas · Drill ' + (index + 1) + ' / ' + order.length : 'Transit'
    const question = role ? `${roles[role].ability} (${roles[role].goal})` : 'You are a parasite at a vent. Which move is valid?'
    const right = role || 'Use a linked exit'
    const options = role ? [role, order[(index+2)%7], order[(index+4)%7]] : [right,'Choose any room','Walk through a locked door']
    prompt.textContent = question
    for (let i=0;i<options.length;i++) {
      const option = options[(i+index)%options.length]
      choices.append(button(option, () => {
        if (option !== right) {
          prompt.textContent = 'Try again · ' + question
          return
        }
        prompt.textContent = role ? `${roles[role].limit} · Counterplay: ${roles[role].counterplay}` : 'Vent travel follows the connected network. Sabotage is a separate action.'
        choices.replaceChildren(button(role ? 'Next' : 'Repeat', () => show(role ? index + 1 : 0)))
        choices.querySelector('button')?.focus()
      }))
    }
    choices.querySelector('button')?.focus()
  }
  const drill = element('drill')
  drill.addEventListener('close', () => box.close())
  drill.append(button('Role & vent practice', () => { box.showModal(); show(0) }))
}
