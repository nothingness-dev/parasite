# PARASITE Architecture

## 1. Authoritative Boundary

- **Server (`server/`)** owns all match state, role assignment, visibility redaction, timers, room movement paths, sabotage coupling, random events, task verification, voting, and end-of-match outcome precedence.
- **Shared rules (`public/js/`)** loaded identically by Node and browser prevent client/server drift:
  - `public/js/room-paths.js` — `WORLD = 1392×696`, collision bounds, equipment obstacles, `REACH`, steering, routing, and spawn positions.
  - `public/js/roles-spec.js` — single definition for all 7 roles (`human`, `medic`, `engineer`, `detective`, `parasite`, `alpha`, `janitor`), ranges, quotas, cooldowns, and experimental opt-in parameters.
  - `public/js/station-rules.js` — sabotage/event coupling matrix, `outpost_ring` powered bridge rules, warning/cooldown defaults, and safe door locking.
  - `public/js/balance-rules.js` — group-size presets (`4–6`, `7–9`, `10–12`, `13–15`) and server validation bounds.
- **Client (`public/js/`, `client/`)** renders authoritative snapshots and submits user intent only. Mouse-based character movement is strictly disabled.

## 2. Server Module Map

| Module | Responsibility |
| --- | --- |
| `server/engine.js` | Socket.IO event wiring, lifecycle orchestration (`startMeeting`, `startVoting`, `endVoting`, `endGame`, `cleanupEmptyRoom`), disconnect grace handling, and task/repair coordination. |
| `server/core/GameState.js` | In-memory room state store and mutations. |
| `server/core/PhaseManager.js` | Valid phase transitions. |
| `server/core/SpatialRuntime.js` | Authoritative interior coordinates, reach/LOS validation, transit timers, and reconnect restoration of in-flight moves. |
| `server/core/EventValidator.js` | Input/payload validation helpers. |
| `server/core/Assembly.js` | Pre-round Departure Hall positions and ready state. |
| `server/core/ChatReceipts.js` | Crew chat delivery correlation and receipts. |
| `server/core/SuitIdentity.js` | 4-digit suit recipe validation and cosmetic serialization. |
| `server/systems/TaskSystem.js` | Task pool assignment, redistribution, and completion checks. |
| `server/systems/SabotageSystem.js` | Sabotage activation, cooldowns, and resolution alerts. |
| `server/systems/VotingSystem.js` | Ballot validation, invalid-vote reopening, and tallying. |
| `server/systems/StationEventSystem.js` | Opt-in random station events (`randomEventsEnabled: false` by default), warning/active/cooldown timers, and safe bulkhead locks. |
| `server/systems/ContaminationSystem.js` | Opt-in gradual room contamination escalation (`experimentalParasiteMechanics: false` by default) and visit-log formatting. |
| `server/systems/EvidenceLog.js` | Match timeline events, scoped clues, body suit captures, discovery notifications, and lifecycle-owned body decay timers. |
| `server/rooms/RoomManager.js` | Room membership, host migration, and settings. |
| `server/state/PlayerManager.js` | Connected player index and socket rebinding. |
| `server/Visibility.js` | Line-of-sight and privacy filtering before emitting payloads. |
| `server/PersistenceManager.js` | Snapshot serialization and worker-safe persistence. |
| `server/game-page.js` | Expands `public/index.html` + `views/*.html` includes and injects Vite build assets. |

Note: `server/engine_shim.js` and `server/engine_shim_modules.js` allow worker-thread shimming without changing engine module structure.

## 3. Client Script & Stylesheet Load Order

### Classic Browser Stylesheets (`public/index.html`)
Loaded strictly in order so cascade specificity remains identical:
1. `public/css/tokens.css` — font faces, `:root` palette/type tokens, base/entry/lobby layout.
2. `public/css/gameplay.css` — station map, HUD, side panel, chat, alerts, minigames.
3. `public/css/phases.css` — role reveal, meeting, voting, results, game-over styles.
4. `public/css/responsive.css` — responsive breakpoints and screen refinements.
5. `containment.css`, `depth.css`, `motion.css`, `room-interior.css`, `loading.css`, `flight.css`, `orbital.css`, `walk.css`.

### Classic Browser Scripts (`public/index.html`)
1. Core utilities & shared rules: `icons.js`, `loading.js`, `/socket.io/socket.io.js`, `sound.js`, `ui-motion.js`, `station-map-geometry.js`, `deck-art.js`, `bench.js`, `instruments.js`, `room-paths.js`, `roles-spec.js`, `station-rules.js`, `balance-rules.js`.
2. Application runtime (shared global `G` and `socket`):
   - `public/js/client.js` — core state, socket lifecycle, lobby, meeting/voting/results, action bar, and HUD orchestration.
   - `public/js/client-audio.js` — mute, volume, reduced-audio sync, and audio settings panel handlers.
   - `public/js/client-minigames.js` — minigame modal lifecycle, cleanup registry, and classic instrument renderers.
   - `public/js/client-evidence.js` — clue feed, evidence drawer state, and truth timeline rendering.
   - `public/js/client-map.js` — station overview map geometry, route previews, and animated transit.
3. Spatial & UI enhancements: `habitat.js`, `room-interior.js`, `suits.js`, `orbit.js`, `pilot.js`, `expedition.js`.

### Vite TypeScript/CSS Layer (`client/main.ts`)
Injected last via `public/build/manifest.json` (`server/game-page.js`):
- `client/console.ts` / `client/console.css` — unified `#console-settings` dialog, 4 audio bus controls (`footsteps`, `equipment`, `ambient`, `danger`), radio draft menu (`client/ui/radio.ts`), and briefing tools.
- `client/interface.css` — shared pixel design tokens, focus rings, large-text wrapping rules, and locked `tabular-nums` readouts/sliders.
- `client/render/`, `client/roles/`, `client/incident/`, `client/access/`, `client/ui/` — PixiJS deck artwork, role briefing scenes, meeting/voting/gameover replay views, accessibility bindings, and muted live captions.

## 4. Key Runtime Invariants

- **Opt-in experimental flags:** Both `experimentalParasiteMechanics` and `randomEventsEnabled` default to `false` so standard rounds stay deterministic unless the host enables them.
- **Single-shot outcome precedence:** `resolveMatchOutcome` enforces exact tie/deadline precedence (reactor meltdown at exact deadline, zero survivors, zero parasites, parasite parity, all tasks complete) and emits `game_over` once (`docs/victory-rules.md`).
- **Four persisted audio buses:** `footsteps`, `equipment`, `ambient`, and `danger` route independently through Web Audio gain nodes (`public/js/sound.js`) and persist across reloads.
- **Unified Settings & calm menus:** Sound, Display, Controls, Accessibility, and Privacy live inside `#console-settings`. `Flight controls` and secondary utilities sit in `#screen-pause` (`#pause-utils`), and `Training bay` sits inside `#screen-how`.
- **Layout & readout stability:** All numeric readouts, sliders, timers, and counters use fixed `ch` tracks + `tabular-nums`, single-line nav/header headings (`Accessibility`, `Communications`), and a full-width grid `.service-bench` inside `#station-practice`.
- **Adaptive frame-rate guard:** `limited-motion-budget` in `room-interior.js` defers cosmetic idle motion when frame times spike while keeping steering, doors, and safety indicators live.
- **Timer cleanup:** `cleanupEmptyRoom`, `endGame`, `permanentlyRemovePlayer`, and `disconnect` clear room timers, sabotage timers, station events, contamination ticks, body decay timers, move timers, active tasks/assists, active repair intervals, and rate-limit buckets.

## 5. Verification Commands

```powershell
npm.cmd run check:syntax
npm.cmd run build
npm.cmd run test
npm.cmd run test:flight
npm.cmd run test:instruments
node tests/architecture-qa.cjs
node tests/layout-stability.cjs
npm.cmd run test:ui          # run solo against an isolated server on port 3000
```

Additional targeted suites live under `tests/`: `audio-accessibility.cjs`, `tasks-minigames.cjs`, `meeting-voting.cjs`, `balance-victory.cjs`, `sabotage-events.cjs`, `parasite-mechanics.cjs`, `gameplay-hud.cjs`, `animations.cjs`, `landing.cjs`, and `suits.cjs`.

Always isolate test runs using a temp `PARASITE_DATA_DIR` and `PARASITE_WORKERS=1`.
