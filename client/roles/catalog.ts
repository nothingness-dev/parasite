export const roles = {
  medic: [
    '#65ffce',
    '#177768',
    '#d4fff0',
    'Shield another player nearby.',
    'Once per round · Blocks the next hit',
  ],
  human: [
    '#72d7ff',
    '#275eaa',
    '#ecfcff',
    'Complete tasks and report bodies.',
    'Watch who enters and leaves.',
  ],
  engineer: [
    '#ffb443',
    '#a45522',
    '#fff2be',
    'Repair sabotage at the affected console.',
    '2 seconds solo · Stay in reach',
  ],
  detective: [
    '#c4a1ff',
    '#6941a2',
    '#f0e3ff',
    'Inspect recent visits at this room’s console.',
    'Once per round · A visit is not proof',
  ],
  parasite: [
    '#ff5778',
    '#9c1647',
    '#ffe2de',
    'Blend in, sabotage and isolate your targets.',
    'Decoy tasks earn no crew progress.',
  ],
  alpha: [
    '#ff7159',
    '#ae2c37',
    '#fff1d1',
    'Strike when your target is alone.',
    'Half the normal attack cooldown',
  ],
  janitor: [
    '#c0f56f',
    '#567432',
    '#f5ffd5',
    'Clean a nearby body before it’s reported.',
    'Once per round · Witnesses keep their clues',
  ],
} as const
export type Role = keyof typeof roles
export const infected = (key: Role) => ['parasite', 'alpha', 'janitor'].includes(key)
export function identify(team: string, variant?: string): Role {
  const base = team === 'parasite' ? 'parasite' : 'human'
  const key = variant as Role
  return Object.hasOwn(roles, key) && infected(key) === infected(base) ? key : base
}
export function colors(key: Role) {
  const [beam, tint, core] = roles[key]
  return `--beam:${beam};--tint:${tint};--core:${core}`
}
