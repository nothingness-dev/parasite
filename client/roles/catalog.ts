export interface RoleRangeSpec {
  readonly action: string
  readonly units: number
  readonly sameRoom: boolean
  readonly requiresLineOfSight: boolean
  readonly label: string
}

export interface RoleSpec {
  readonly key: Role
  readonly team: 'human' | 'parasite'
  readonly variant: string | null
  readonly beam: string
  readonly tint: string
  readonly core: string
  readonly goal: string
  readonly ability: string
  readonly limit: string
  readonly range: RoleRangeSpec
  readonly usesPerRound: number | null
  readonly cooldownMs: number | null
  readonly killCooldownMultiplier: number
  readonly repairDurationMs: number
  readonly ventCooldownMs: number | null
  readonly cameraCooldownMs: number | null
  readonly counterplay: string
}

export type Role = 'medic' | 'human' | 'engineer' | 'detective' | 'parasite' | 'alpha' | 'janitor'

type SharedRoleSpec = {
  roles: Record<Role, RoleSpec>
  infected: (key: Role) => boolean
  identify: (team: string, variant?: string) => Role
  describeLimit: (specOrKey: RoleSpec | Role, settings?: Record<string, unknown>) => string
}

const shared = (window as unknown as { RoleSpec: SharedRoleSpec }).RoleSpec

export const roles = shared.roles
export const infected = shared.infected
export const identify = shared.identify
export const describeLimit = shared.describeLimit
export function colors(key: Role) {
  const { beam, tint, core } = roles[key]
  return `--beam:${beam};--tint:${tint};--core:${core}`
}
