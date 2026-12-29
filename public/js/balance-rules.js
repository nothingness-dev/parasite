// Shared group-size balance brackets, ratio validation, and victory precedence rules.
// Consumed identically by Node server modules and browser UI scripts (no phase labels).
;(function (root) {
  const BRACKETS = [
    {
      id: 'small',
      label: 'Small crew (4–6)',
      minPlayers: 4,
      maxPlayers: 6,
      parasiteCount: 1,
      taskCount: 3,
      killCooldownMs: 35000,
      meetingDurationMs: 25000,
      votingDurationMs: 20000,
      sabotageCooldownMs: 45000,
      reactorTimerMs: 45000,
    },
    {
      id: 'medium',
      label: 'Medium crew (7–9)',
      minPlayers: 7,
      maxPlayers: 9,
      parasiteCount: 2,
      taskCount: 4,
      killCooldownMs: 30000,
      meetingDurationMs: 35000,
      votingDurationMs: 25000,
      sabotageCooldownMs: 40000,
      reactorTimerMs: 45000,
    },
    {
      id: 'large',
      label: 'Large crew (10–12)',
      minPlayers: 10,
      maxPlayers: 12,
      parasiteCount: 3,
      taskCount: 5,
      killCooldownMs: 27500,
      meetingDurationMs: 45000,
      votingDurationMs: 30000,
      sabotageCooldownMs: 35000,
      reactorTimerMs: 45000,
    },
    {
      id: 'full',
      label: 'Full crew (13–15)',
      minPlayers: 13,
      maxPlayers: 15,
      parasiteCount: 4,
      taskCount: 6,
      killCooldownMs: 25000,
      meetingDurationMs: 55000,
      votingDurationMs: 35000,
      sabotageCooldownMs: 35000,
      reactorTimerMs: 45000,
    },
  ]

  const VICTORY_PRECEDENCE = [
    'already_ended',
    'reactor_expired',
    'no_survivors',
    'parasites_eliminated',
    'parasites_outnumber',
    'tasks_complete',
  ]

  function clampCrewSize(playerCount) {
    const n = parseInt(playerCount, 10)
    if (!Number.isFinite(n)) return 4
    return Math.max(4, Math.min(15, n))
  }

  function bracketFor(playerCount) {
    const n = clampCrewSize(playerCount)
    return BRACKETS.find((b) => n >= b.minPlayers && n <= b.maxPlayers) || BRACKETS[0]
  }

  function maxParasitesFor(playerCount) {
    const n = clampCrewSize(playerCount)
    return Math.max(1, Math.floor((n - 1) / 2))
  }

  function isValidParasiteRatio(playerCount, parasiteCount) {
    if (parasiteCount === null || parasiteCount === undefined || parasiteCount === '' || parasiteCount === 'auto') {
      return true
    }
    const n = parseInt(playerCount, 10)
    const p = parseInt(parasiteCount, 10)
    if (!Number.isFinite(n) || !Number.isFinite(p)) return false
    if (p < 1) return false
    return p * 2 < n
  }

  function recommendedSettings(playerCount) {
    const b = bracketFor(playerCount)
    return {
      parasiteCount: b.parasiteCount,
      taskCount: b.taskCount,
      killCooldown: b.killCooldownMs,
      meetingDuration: b.meetingDurationMs,
      votingDuration: b.votingDurationMs,
    }
  }

  function formatBracketSummary(playerCount) {
    const n = clampCrewSize(playerCount)
    const b = bracketFor(n)
    const killSecs = Math.round(b.killCooldownMs / 100) / 10
    const discussSecs = Math.round(b.meetingDurationMs / 1000)
    const voteSecs = Math.round(b.votingDurationMs / 1000)
    return `Recommended for ${n} crew (${b.label}): ${b.parasiteCount} parasite${b.parasiteCount === 1 ? '' : 's'} · ${b.taskCount} tasks · ${killSecs}s strike cd · ${discussSecs}s / ${voteSecs}s vote`
  }

  const api = {
    BRACKETS,
    VICTORY_PRECEDENCE,
    bracketFor,
    maxParasitesFor,
    isValidParasiteRatio,
    recommendedSettings,
    formatBracketSummary,
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.BalanceRules = api
})(typeof window === 'undefined' ? globalThis : window)
