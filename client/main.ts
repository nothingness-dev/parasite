import { installRadio } from "./ui/radio"
import { installRoleDrill } from "./ui/training"
import { installController } from "./access/controller"
import './render/station'
import { installIncident } from './incident'
import { installRoles } from './roles'
import { installAirlock } from './airlock'
import { installConsole } from './console'
import { installShipyard } from './ship'
import './console.css'
import './style.css'
import { installSignals } from './ui/signals'
import { installKeys } from './access/keys'
import { installAccess } from './access/preferences'
import { installAtlas } from './navigation/atlas'
import { installSession } from './network/session'
import { watchDeck } from './render'
import { installNotebook } from './ui/notebook'
import './incident/frames.css'
import './incident/ballot.css'
import './incident/hearing.css'
import './incident/debrief.css'
import './incident/suits.css'
import './incident/motion.css'
import './interface.css'

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : (target as Node | null)?.parentElement ?? null
  if (!el) return false
  const match = el.closest('input, textarea, select, [contenteditable]')
  if (!match) return false
  if (match instanceof HTMLInputElement) {
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes(match.type)
  }
  if (match.hasAttribute('contenteditable')) {
    return match.getAttribute('contenteditable') !== 'false'
  }
  return true
}

function installSelectionLock() {
  document.addEventListener(
    'dragstart',
    (e) => {
      const el = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null
      if (!isEditableTarget(el) && !el?.closest('[draggable="true"]')) {
        e.preventDefault()
      }
    },
    true,
  )
  document.addEventListener('selectstart', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault()
    }
  })
}

installSelectionLock()
installAccess()
installKeys()
installSession()
installAtlas()
installNotebook()
installSignals()
watchDeck()
installShipyard()
installConsole()
installAirlock()
installRoles()
installIncident()
installController()
installRoleDrill()
installRadio()
