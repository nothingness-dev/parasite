# Parasite

Trust no one. Survive.

Parasite is a lightweight browser-based social deduction game built with Node.js, Express, Socket.IO, and vanilla HTML/CSS/JavaScript. Players create or join a room, receive hidden roles, move between station rooms, complete tasks, report bodies, call meetings, vote, and survive sabotage.

## Features

- Real-time multiplayer rooms with Socket.IO
- 4-10 players per room
- Station Core and Outpost Ring maps with different movement layouts
- Host-configurable parasite count, task count, cooldowns, phase timers, role variants, voting, and map
- Human and parasite roles with unique variants (Medic, Engineer, Detective, Alpha, Janitor)
- Private parasite team knowledge
- Room-based movement with travel delay
- Tasks, fake tasks, task cooldowns, and task redistribution after human deaths
- Kill cooldowns and body reporting
- Meetings, vote progress, skip-majority and tie handling, and readable ejection results
- Sabotages: lights, reactor, doors, and communications
- Security cameras for information gathering (humans in Security)
- Janitor parasite variant that cleans dead bodies
- Witness-scoped Clue Feed for reports, vent disturbances, camera traces, inspections, and other collected evidence
- Private truth recording that reveals kills, saves, vents, cleanup, and hidden abilities only after the match
- Body evidence decay with a synchronized countdown and automatic removal
- Role-specific ability buttons in the action bar
- Keyboard- and touch-friendly role selectors and minigames with focus-safe dialogs
- Server-authoritative one-use abilities and camera cooldown recovery after reconnect
- Post-game Truth Timeline showing what actually happened in chronological order
- Rich synthesized audio system
- Ghost chat for dead players
- Reconnect recovery with a short grace period
- Debounced on-disk recovery for active rooms across server restarts
- Worker-thread game engines with room-affinity routing
- Automatic room lifecycle cleanup
- Server-side validation for room IDs, player names, socket ownership, vote targets, and action phases

## Screenshots

![Lobby](docs/screenshots/lobby.png)
![Gameplay](docs/screenshots/gameplay.png)
![Sabotage](docs/screenshots/sabotage.png)
![Result](docs/screenshots/Result.png)

## Gameplay

### Roles

**Humans**

- Complete all real tasks.
- Report bodies.
- Call emergency meetings.
- Vote out parasites.
- Fix sabotages.
- Use security cameras (from Security room).
- Role variants: Medic (protect players), Detective (inspect room visitors), Engineer (faster sabotage fix).

Humans win when all tasks are completed or all parasites are eliminated.

**Parasites**

- Eliminate humans.
- Trigger sabotages.
- Blend in using fake tasks.
- Vote strategically during meetings.
- Role variants: Alpha (halved kill cooldown), Janitor (clean dead bodies once per game).

Parasites win when living parasites are greater than or equal to living humans, or when reactor meltdown is not fixed in time.

### Rooms

| Room | Purpose | Sabotage Fix |
| --- | --- | --- |
| Lab | Research and analysis | Lights |
| Reactor | Power core | Reactor |
| Security | Surveillance | Doors |
| Storage | Supplies and cargo | None |
| MedBay | Medical treatment | None |
| Communications | Station communications | Comms |

### Core Loop

```text
Move -> Tasks -> Sabotage -> Kill
  |
Report -> Meeting -> Vote -> Results -> Repeat
```

### Rules

- Dead players cannot move, vote, report, kill, fix sabotages, or use normal chat.
- Dead players can use Ghost Chat.
- Humans can report unreported bodies in their current room.
- Players can only vote during the voting phase.
- Players cannot vote for themselves.
- Vote targets must be alive players, or `skip`.
- Sabotages can only be triggered by living parasites during gameplay.
- Only one sabotage can be active at a time.
- Actions that finish after a phase change are interrupted instead of mutating state.
- Player names must be 2-20 characters and may contain letters, numbers, spaces, underscores, and hyphens.

## Player Scaling

| Players | Parasites |
| --- | --- |
| 4-6 | 1 |
| 7-8 | 2 |
| 9-10 | 3 |

## Quick Start

### Requirements

- Node.js 18+ recommended
- npm

### Install

```bash
npm install
```

### Run

```bash
npm start
```

Then open:

```text
http://localhost:3000
```

The server binds to `0.0.0.0` and uses `PORT` when provided:

```bash
PORT=8080 npm start
```

On Windows PowerShell:

```powershell
$env:PORT = "8080"
npm start
```

## Configuration

Core game constants live in [server/utils/Constants.js](server/utils/Constants.js).

Important values:

```javascript
MIN_PLAYERS: 4,
MAX_PLAYERS: 10,
MEETING_DURATION: 30000,
VOTING_DURATION: 20000,
RESULTS_DURATION: 8000,
TASK_COOLDOWN: 3000,
KILL_COOLDOWN: 45000,
SABOTAGE_COOLDOWN: 45000,
REACTOR_TIMER: 45000,
TASKS_PER_PLAYER: 3
```

## Project Structure

```text
parasite/
|-- server.js
|-- package.json
|-- *_test.js
|-- public/
|   |-- index.html
|   |-- css/
|   |   `-- style.css
|   `-- js/
|       |-- client.js
|       |-- icons.js
|       `-- sound.js
`-- server/
    |-- engine.js
    |-- engine_shim.js
    |-- PersistenceManager.js
    |-- core/
    |   |-- EventValidator.js
    |   |-- GameState.js
    |   `-- PhaseManager.js
    |-- rooms/
    |   `-- RoomManager.js
    |-- state/
    |   `-- PlayerManager.js
    |-- systems/
    |   |-- SabotageSystem.js
    |   |-- TaskSystem.js
    |   `-- VotingSystem.js
    `-- utils/
        `-- Constants.js
```

## Architecture

```text
Browser client
  | Socket.IO
Node.js edge server
  | Worker-thread routing by room
Game engine workers
  |-- RoomManager: room lifecycle, settings, and host tracking
  |-- PlayerManager: socket-to-player and player state
  |-- GameState: per-room gameplay state
  |-- PhaseManager: legal phase transitions
  |-- EventValidator: input validation
  |-- TaskSystem: role assignment, tasks, redistribution
  |-- SabotageSystem: sabotage effects and cleanup
  |-- VotingSystem: vote casting and tallying
  `-- PersistenceManager: active-room snapshots and recovery
```

## Security And Reliability Notes

- Active room state is kept in memory and periodically snapshotted to `data/game_state.json` for restart recovery.
- Disconnected players receive a limited reconnect grace period; recovery is not indefinite.
- This project does not include accounts or public matchmaking.
- Socket actions are checked against the connected socket to prevent basic player impersonation.
- Dynamic chat and player-rendered content is escaped in the browser.
- For public deployments, add rate limiting, origin restrictions, authentication, and centralized persistence before running untrusted large public games.

## Deployment

### Render

Create `render.yaml`:

```yaml
services:
  - type: web
    name: parasite
    env: node
    buildCommand: npm install
    startCommand: npm start
    plan: free
```

### Railway

```bash
railway login
railway init
railway up
```

### Fly.io

```bash
fly launch
fly deploy
```

### VPS

```bash
npm install
npm start
```

For a long-running production process, use a process manager such as PM2:

```bash
npm install -g pm2
pm2 start server.js --name parasite
pm2 save
```

## Development

Run the static contract checks and syntax checks without starting the server:

```bash
npm test
npm run check:syntax
```

The integration tests expect a running server at `http://localhost:3000`:

```bash
npm start
npm run test:smoke
npm run test:features
npm run test:evidence
npm run test:reconnect
npm run test:full-flow
```

### Local demo room

Start the server, then run the mock players in a second terminal:

```bash
npm start
npm run demo:bots
```

The mock runner creates three players and prints a room code. Join that room from the browser as the fourth player. The match starts automatically, while the mock players move through rooms and occasionally trigger sabotage so the real gameplay UI can be explored without coordinating multiple people.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Backend | Node.js, Express |
| Real-time | Socket.IO |
| Frontend | Vanilla HTML, CSS, JavaScript |
| Persistence | In memory with local JSON snapshots |
| Build tools | None |

## Future Ideas

- More maps with asymmetric routes and map-specific systems
- More sabotage types
- Unit tests for isolated state transitions and validation rules
- Public/private room options
- Host migration messaging
- Shared persistence for multi-instance deployments

## License

MIT. See [LICENSE](LICENSE).
