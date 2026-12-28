export interface RoleSpec {
  readonly beam: string
  readonly tint: string
  readonly core: string
  readonly goal: string
  readonly ability: string
  readonly limit: string
}

export const roles = {
  medic: {
    beam: '#65ffce',
    tint: '#177768',
    core: '#d4fff0',
    goal: 'Finish tasks and keep the crew alive.',
    ability: 'Shield another player nearby.',
    limit: 'Once per round · Blocks next hit',
  },
  human: {
    beam: '#72d7ff',
    tint: '#275eaa',
    core: '#ecfcff',
    goal: 'Finish tasks and eject all parasites.',
    ability: 'Report bodies and call hearings.',
    limit: 'No special skill · Track movement',
  },
  engineer: {
    beam: '#ffb443',
    tint: '#a45522',
    core: '#fff2be',
    goal: 'Finish tasks and stabilize systems.',
    ability: 'Repair sabotage at its console.',
    limit: '2s solo repair (4s normal) · In reach',
  },
  detective: {
    beam: '#c4a1ff',
    tint: '#6941a2',
    core: '#f0e3ff',
    goal: 'Finish tasks and expose suspects.',
    ability: 'Inspect recent room visits.',
    limit: 'Once per round · Visit is not proof',
  },
  parasite: {
    beam: '#ff5778',
    tint: '#9c1647',
    core: '#ffe2de',
    goal: 'Outnumber crew before tasks finish.',
    ability: 'Strike, sabotage and use vents.',
    limit: 'Decoy tasks earn no progress',
  },
  alpha: {
    beam: '#ff7159',
    tint: '#ae2c37',
    core: '#fff1d1',
    goal: 'Outnumber crew with fast strikes.',
    ability: 'Strike, sabotage and use vents.',
    limit: 'Half attack cooldown · Watch witnesses',
  },
  janitor: {
    beam: '#c0f56f',
    tint: '#567432',
    core: '#f5ffd5',
    goal: 'Outnumber crew and hide evidence.',
    ability: 'Clean a nearby body silently.',
    limit: 'Once per round · Clues stay logged',
  },
} as const satisfies Record<string, RoleSpec>

export type Role = keyof typeof roles
export const infected = (key: Role) => ['parasite', 'alpha', 'janitor'].includes(key)
export function identify(team: string, variant?: string): Role {
  const base = team === 'parasite' ? 'parasite' : 'human'
  const key = variant as Role
  return Object.hasOwn(roles, key) && infected(key) === infected(base) ? key : base
}
export function colors(key: Role) {
  const { beam, tint, core } = roles[key]
  return `--beam:${beam};--tint:${tint};--core:${core}`
}
