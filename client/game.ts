// Typed boundary to the authoritative session and existing DOM shell.
export type Point = { x: number; y: number }
export type Equipment = Point & { w: number; h: number; kind: string }
export interface Station {
  id: string
  name: string
  adjacency: Record<string, string[]>
}
export interface Session {
  playerId: string
  roomId: string
  phase: string
  players: { id: string; name: string; ready?: boolean; look?: string; crewSeat?: number }[]
  movementRoute?: { passageId?: string }
  currentRoom: string
  map: Station | null
  doors: Record<string, boolean>
  isAlive: boolean
  isMoving: boolean
  visibleBodies?: {
    bodyId: string
    playerId?: string
    playerName?: string
    room?: string
    position?: Point | null
    reported?: boolean
    kit?: { look: string; seat: number; pose?: number; flip?: boolean }
  }[]
  activeSabotage?: { type: string }
}
declare global {
  const G: Session
  const RoomPaths: {
    layout(room: string, map: string): { equipment: Equipment[] }
    passage(
      map: string,
      from: string,
      to: string,
      alarm?: string,
    ): { duration: number; blocked: boolean; bridge: boolean }
  }
  const RoomExplorer: {
    open(): void
    close(): void
    positionOf(id: string): Point | null
    interact?(): boolean
    cancelInteract?(): void
    act?(action: string): unknown
  }
  function moveToRoom(room: string): void
  function closeCommandMenu(restore?: boolean): void
  function isChatOpen(): boolean
  function toggleEvidence(): void
  function closeEvidence(): void
  function toggleMissionPanel(name: string): void
  function closeGamePanel(): void
  function toggleChat(): void
  function prefersReducedMotion(): boolean
}
export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error('Missing game control ' + id)
  return el as T
}
export function button(text: string, action: () => void) {
  const node = document.createElement('button')
  node.type = 'button'
  node.className = 'expedition-btn'
  node.textContent = text
  node.onclick = action
  return node
}
