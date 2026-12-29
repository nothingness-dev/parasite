// Shared role rules & descriptions consumed by both the Node server and browser UI.
// Numeric rules derive from RoomPaths.REACH and centralized DEFAULTS so descriptions never drift.
;(function (root) {
  const RoomPaths =
    typeof module !== 'undefined' && typeof require === 'function'
      ? require('./room-paths')
      : root.RoomPaths
  const REACH = RoomPaths?.REACH || {
    kill: 78,
    protect: 90,
    report: 105,
    clean: 90,
    task: 100,
    fix: 100,
    camera: 100,
    inspect: 100,
    meeting: 95,
    vent: 90,
    exit: 85,
    sabotage: 100,
  }

  const DEFAULTS = {
    baseKillCooldownMs: 45000,
    cameraCooldownMs: 15000,
    ventCooldownMs: 3000,
    taskCooldownMs: 3000,
    normalRepairMs: 4000,
    engineerRepairMs: 2000,
  }

  const envStep =
    typeof process !== 'undefined' && process.env && process.env.PARASITE_CONTAM_STEP_MS
      ? parseInt(process.env.PARASITE_CONTAM_STEP_MS, 10)
      : 0

  const EXPERIMENTAL = {
    contaminationMaxLevel: 3,
    contaminationStepMs: envStep >= 200 ? envStep : 18000,
    contaminationCooldownMs: 35000,
    hazardTaskCooldownPenaltyMs: 2500,
    spoofQuotaPerRound: 1,
    spoofCooldownMs: 25000,
    stages: ['', 'TRACE', 'SPREADING', 'HAZARD'],
  }

  function secs(ms) {
    const val = Math.round(ms / 100) / 10
    return Number.isInteger(val) ? `${val}s` : `${val.toFixed(1)}s`
  }

  const roles = {
    medic: {
      key: 'medic',
      team: 'human',
      variant: 'medic',
      beam: '#65ffce',
      tint: '#177768',
      core: '#d4fff0',
      goal: 'Finish tasks and keep the crew alive.',
      ability: 'Shield one nearby living crewmate from the next attack.',
      range: {
        action: 'protect',
        units: REACH.protect,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `${REACH.protect} units · same room`,
      },
      usesPerRound: 1,
      cooldownMs: null,
      killCooldownMultiplier: 1,
      repairDurationMs: DEFAULTS.normalRepairMs,
      ventCooldownMs: null,
      cameraCooldownMs: DEFAULTS.cameraCooldownMs,
      counterplay: 'Shield breaks on the next hit; attacking someone else or eliminating the Medic first bypasses it.',
      limit: `1 per round · ${REACH.protect}u range · Blocks next hit`,
    },
    human: {
      key: 'human',
      team: 'human',
      variant: null,
      beam: '#72d7ff',
      tint: '#275eaa',
      core: '#ecfcff',
      goal: 'Finish tasks and eject all parasites.',
      ability: 'Report bodies, call hearings, repair consoles and check Security cameras.',
      range: {
        action: 'camera',
        units: REACH.camera,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `Report ${REACH.report} · Camera ${REACH.camera} · Meeting ${REACH.meeting} units`,
      },
      usesPerRound: null,
      cooldownMs: DEFAULTS.cameraCooldownMs,
      killCooldownMultiplier: 1,
      repairDurationMs: DEFAULTS.normalRepairMs,
      ventCooldownMs: null,
      cameraCooldownMs: DEFAULTS.cameraCooldownMs,
      counterplay: 'Lights Out disables Security cameras; parasites can isolate lone workers away from consoles.',
      limit: `No quota · Camera ${secs(DEFAULTS.cameraCooldownMs)} cd · ${REACH.report}u report`,
    },
    engineer: {
      key: 'engineer',
      team: 'human',
      variant: 'engineer',
      beam: '#ffb443',
      tint: '#a45522',
      core: '#fff2be',
      goal: 'Finish tasks and stabilize station emergencies.',
      ability: 'Repair any active sabotage at its console twice as fast.',
      range: {
        action: 'fix',
        units: REACH.fix,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `${REACH.fix} units · repair console`,
      },
      usesPerRound: null,
      cooldownMs: DEFAULTS.engineerRepairMs,
      killCooldownMultiplier: 1,
      repairDurationMs: DEFAULTS.engineerRepairMs,
      ventCooldownMs: null,
      cameraCooldownMs: DEFAULTS.cameraCooldownMs,
      counterplay: 'Moving interrupts the repair; Door Lock or ambushing the repair room stalls recovery.',
      limit: `${secs(DEFAULTS.engineerRepairMs)} solo repair (${secs(DEFAULTS.normalRepairMs)} normal) · ${REACH.fix}u`,
    },
    detective: {
      key: 'detective',
      team: 'human',
      variant: 'detective',
      beam: '#c4a1ff',
      tint: '#6941a2',
      core: '#f0e3ff',
      goal: 'Finish tasks and expose suspects.',
      ability: 'Inspect recent room entry logs from the local room console.',
      range: {
        action: 'inspect',
        units: REACH.inspect,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `${REACH.inspect} units · current room`,
      },
      usesPerRound: 1,
      cooldownMs: null,
      killCooldownMultiplier: 1,
      repairDurationMs: DEFAULTS.normalRepairMs,
      ventCooldownMs: null,
      cameraCooldownMs: DEFAULTS.cameraCooldownMs,
      counterplay: 'Lights Out takes the console offline and pauses logging; visits show presence, not guilt.',
      limit: `1 per round · ${REACH.inspect}u range · Offline in blackout`,
    },
    parasite: {
      key: 'parasite',
      team: 'parasite',
      variant: null,
      beam: '#ff5778',
      tint: '#9c1647',
      core: '#ffe2de',
      goal: 'Outnumber crew before all tasks finish.',
      ability: 'Eliminate humans at close range, sabotage systems and use vents.',
      range: {
        action: 'kill',
        units: REACH.kill,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `Strike ${REACH.kill} · Vent ${REACH.vent} · Sabotage ${REACH.sabotage} units`,
      },
      usesPerRound: null,
      cooldownMs: DEFAULTS.baseKillCooldownMs,
      killCooldownMultiplier: 1,
      repairDurationMs: DEFAULTS.normalRepairMs,
      ventCooldownMs: DEFAULTS.ventCooldownMs,
      cameraCooldownMs: null,
      counterplay: 'Stay in pairs, keep sightlines around equipment and note vent disturbances or decoy tasks.',
      limit: `${secs(DEFAULTS.baseKillCooldownMs)} strike cd · ${REACH.kill}u · Vent ${secs(DEFAULTS.ventCooldownMs)} cd`,
    },
    alpha: {
      key: 'alpha',
      team: 'parasite',
      variant: 'alpha',
      beam: '#ff7159',
      tint: '#ae2c37',
      core: '#fff1d1',
      goal: 'Outnumber crew with rapid eliminations.',
      ability: 'Eliminate humans at half the standard cooldown, sabotage and vent.',
      range: {
        action: 'kill',
        units: REACH.kill,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `Strike ${REACH.kill} · Vent ${REACH.vent} · Sabotage ${REACH.sabotage} units`,
      },
      usesPerRound: null,
      cooldownMs: Math.round(DEFAULTS.baseKillCooldownMs * 0.5),
      killCooldownMultiplier: 0.5,
      repairDurationMs: DEFAULTS.normalRepairMs,
      ventCooldownMs: DEFAULTS.ventCooldownMs,
      cameraCooldownMs: null,
      counterplay: 'Faster kills leave bodies more often; travel in groups, use Medic shields and track witnesses.',
      limit: `${secs(Math.round(DEFAULTS.baseKillCooldownMs * 0.5))} strike cd (½ base) · ${REACH.kill}u · Vent ${secs(DEFAULTS.ventCooldownMs)} cd`,
    },
    janitor: {
      key: 'janitor',
      team: 'parasite',
      variant: 'janitor',
      beam: '#c0f56f',
      tint: '#567432',
      core: '#f5ffd5',
      goal: 'Outnumber crew and conceal eliminations.',
      ability: 'Remove one unreported, undecayed body silently from the floor.',
      range: {
        action: 'clean',
        units: REACH.clean,
        sameRoom: true,
        requiresLineOfSight: true,
        label: `Clean ${REACH.clean} · Strike ${REACH.kill} units`,
      },
      usesPerRound: 1,
      cooldownMs: DEFAULTS.baseKillCooldownMs,
      killCooldownMultiplier: 1,
      repairDurationMs: DEFAULTS.normalRepairMs,
      ventCooldownMs: DEFAULTS.ventCooldownMs,
      cameraCooldownMs: null,
      counterplay: 'Cannot clean reported or decayed bodies; missing crew and room entry logs still expose gaps.',
      limit: `1 cleanup · ${REACH.clean}u range · Strike ${secs(DEFAULTS.baseKillCooldownMs)} cd`,
    },
  }

  function infected(key) {
    return key === 'parasite' || key === 'alpha' || key === 'janitor'
  }

  function identify(team, variant) {
    const base = team === 'parasite' ? 'parasite' : 'human'
    return Object.hasOwn(roles, variant) && infected(variant) === infected(base) ? variant : base
  }

  function getRoleSpec(team, variant) {
    return roles[identify(team, variant)]
  }

  function variantPool(team) {
    return team === 'parasite' ? ['alpha', 'janitor'] : ['medic', 'engineer', 'detective']
  }

  function getKillCooldownMs(baseMs, variant) {
    const base = Number.isFinite(Number(baseMs)) && Number(baseMs) > 0 ? Number(baseMs) : DEFAULTS.baseKillCooldownMs
    const spec = getRoleSpec('parasite', variant)
    return Math.round(base * (spec.killCooldownMultiplier || 1))
  }

  function getRepairDurationMs(variant) {
    const spec = getRoleSpec('human', variant)
    return spec.repairDurationMs || DEFAULTS.normalRepairMs
  }

  function describeLimit(specOrKey, settings = {}) {
    const spec = typeof specOrKey === 'string' ? roles[specOrKey] : specOrKey
    if (!spec) return ''
    if (spec.key === 'parasite' || spec.key === 'alpha' || spec.key === 'janitor') {
      const baseMs =
        Number.isFinite(Number(settings?.killCooldown)) && Number(settings.killCooldown) > 0
          ? Number(settings.killCooldown)
          : DEFAULTS.baseKillCooldownMs
      const strike = secs(getKillCooldownMs(baseMs, spec.variant))
      const vent = secs(spec.ventCooldownMs || DEFAULTS.ventCooldownMs)
      if (spec.key === 'janitor') return `1 cleanup · ${spec.range.units}u · Strike ${strike} cd`
      if (spec.key === 'alpha') return `${strike} strike cd (½ base) · ${spec.range.units}u · Vent ${vent} cd`
      return `${strike} strike cd · ${spec.range.units}u · Vent ${vent} cd`
    }
    return spec.limit
  }

  const api = {
    DEFAULTS,
    EXPERIMENTAL,
    REACH,
    roles,
    infected,
    identify,
    getRoleSpec,
    variantPool,
    getKillCooldownMs,
    getRepairDurationMs,
    describeLimit,
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.RoleSpec = api
})(typeof window === 'undefined' ? globalThis : window)
