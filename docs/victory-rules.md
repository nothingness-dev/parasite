# PARASITE — Balance & Victory Rules

This document records the authoritative group-size balance presets, ratio constraints, and simultaneous-event resolution order implemented in `public/js/balance-rules.js`, `server/rooms/RoomManager.js`, `server/systems/TaskSystem.js`, and `server/engine.js`.

## 1. Group-Size Balance Brackets

Hosts can keep manual overrides inside valid bounds or apply the recommended preset in one click from the lobby settings panel (`#lobby-balance-preset`).

| Bracket | Players | Auto Parasites | Tasks / Human | Strike Cooldown | Discussion | Voting | Sabotage Cooldown (preset ref) | Reactor Timer |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Small | 4–6 | 1 | 3 | 35s | 25s | 20s | 45s | 45s |
| Medium | 7–9 | 2 | 4 | 30s | 35s | 25s | 40s | 45s |
| Large | 10–12 | 3 | 5 | 27.5s | 45s | 30s | 35s | 45s |
| Full | 13–15 | 4 | 6 | 25s | 55s | 35s | 35s | 45s |

### Role Variant Pools
When `enableRoleVariants` is enabled:
- **Humans:** up to 1 `medic`, 1 `engineer`, 1 `detective` (remaining crew are standard `human`).
- **Parasites:** up to 1 `alpha` (½ strike cooldown), 1 `janitor` (1 body cleanup per round); remaining parasites are standard `parasite`.

### Ratio Validation
- **Invariant:** `parasites * 2 < players` (strictly fewer than half the crew).
- Enforced identically on the client (`#lobby-parasites` check), on the server in `RoomManager.createRoom()` / `RoomManager.updateSettings()`, in `start_game`, and defensively clamped inside `TaskSystem.assignRoles()`.

## 2. Simultaneous-Event Victory Precedence

All end-of-match checks funnel through `resolveMatchOutcome()` and `endGame()` in `server/engine.js`. Checks execute strictly in the following order:

1. **Already ended (`state.phase === "game_over"`)** — immediate no-op (`false`). Guarantees **at most one** `game_over` emission and **zero** phantom post-game events.
2. **Reactor meltdown deadline expired** (`state.phase === "gameplay"` and `activeSabotage.type === "reactor"` and `Date.now() >= activeSabotage.endsAt`) — emits `reactor_exploded` **strictly once**, then ends match: **`parasites` win** (`"Reactor exploded!"`).
   - Takes precedence even if the final task finishes in the same tick after `endsAt` passes before Node's timeout callback runs.
   - Never emits `reactor_exploded` if the match already ended in step 1.
3. **No living survivors (`aliveParasites === 0 && aliveHumans === 0`)** — ends match: **`parasites` win** (`"No living crew left"`).
4. **All parasites eliminated (`aliveParasites === 0 && aliveHumans > 0`)** — ends match: **`humans` win** (`"All parasites eliminated"`).
5. **Parasites reach parity or outnumber humans (`aliveParasites >= aliveHumans`)** — ends match: **`parasites` win** (`"Parasites outnumber humans"`).
   - Takes precedence over task completion when a kill or permanent human removal reaches parity simultaneously.
6. **All human tasks complete (`taskSystem.checkAllTasksComplete`)** — ends match: **`humans` win** (`"All tasks done"`).

## 3. Disconnects, Grace Window & Single Verdict Guarantee

- **Temporary socket disconnect:** Players enter a 5-minute reconnect grace period (`RECONNECT_GRACE_MS`). They remain counted in the living roster and **do not** prematurely trigger victory conditions.
- **Permanent departure (`leave_room` or grace expiration):** `permanentlyRemovePlayer()` removes the player from `aliveStatus`, updates task redistribution, and immediately runs `resolveMatchOutcome({ includeTasks: true })` during any active round (`role_reveal`, `gameplay`, `meeting`, `voting`, `results`).
- **Idempotency:** `endGame()` returns `true` only for the single winning state transition and `false` on any subsequent call. Every match produces **exactly one** valid `state.gameOver` record and emits `game_over` **exactly once**.
