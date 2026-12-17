import './style.css'
import { installSignals } from './ui/signals'
import { installKeys } from './access/keys'
import { installAccess } from './access/preferences'
import { installAtlas } from './navigation/atlas'
import { installSession } from './network/session'
import { watchDeck } from './render'
import { installNotebook } from './ui/notebook'

installAccess()
installKeys()
installSession()
installAtlas()
installNotebook()
installSignals()
watchDeck()
