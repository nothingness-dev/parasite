# PARASITE

PARASITE is a real-time browser social-deduction game set aboard a failing space station. Create a private room, bring together four to ten players, discover your role, and survive the round through tasks, deception, meetings, votes, and sabotage.

It is built with Node.js, Express, Socket.IO, worker-thread game engines, and vanilla HTML, CSS, and JavaScript.

**Station Core** routes players through a central junction. **Outpost Ring** connects neighboring rooms in a loop. Click your current room to enter it or an available neighboring room to travel. Inside, click the floor to walk and select consoles or nearby crew to interact.

Mission opens beside the map; Evidence and Chat have their own controls. During a round, open **Actions > Mission menu** to reach **Sound and appearance**. The Abyss, Spore and Cinder palettes persist locally, and animations respect the system reduced-motion preference.

## What Players Can Do

- Create or join private rooms for 4-10 players.
- Play on Station Core or Outpost Ring, including map-specific movement and vent routes.
- Complete interactive tasks, report bodies, call meetings, and vote suspects out.
- Sabotage lights, reactor, doors, or communications as a parasite.
- Use role variants: Medic, Engineer, Detective, Alpha, and Janitor.
- Collect witness-scoped clues from reports, vents, camera traces, and inspections.
- Use live communications while alive and ghost chat after death.
- Reconnect during an active round and recover role, tasks, cooldowns, and meeting context.
- Review a post-game Truth Timeline that reveals hidden actions after the match.

## How A Round Works

1. The host creates a room and configures the match.
2. Each player receives a hidden Human or Parasite role.
3. Humans move through the station, complete their real tasks, fix sabotages, and investigate clues.
4. Parasites eliminate players, perform fake tasks, sabotage the station, and avoid suspicion.
5. Reports or emergency calls open a meeting. Players discuss, vote, and return to the station unless the game ends.

Humans win by completing all real tasks or eliminating all parasites. Parasites win by reaching parity with humans or by allowing a reactor meltdown to expire.

## Roles

| Team | Base role | Variant abilities |
| --- | --- | --- |
| Human | Complete tasks, fix sabotages, report, discuss, and vote | Medic protects a player, Detective inspects room visitors, Engineer fixes sabotage faster |
| Parasite | Eliminate players, fake tasks, sabotage, deceive, and vote | Alpha has a reduced kill cooldown, Janitor can clean one body |

## Maps

| Map | Style | Special feature |
| --- | --- | --- |
| Station Core | Compact, highly connected station | Fast rotations between all rooms |
| Outpost Ring | Restricted circular route | Parasite vent routes between Reactor/MedBay and Lab/Storage |

The station contains Lab, Reactor, Security, Storage, MedBay, and Communications. Security provides surveillance information; sabotages affect different areas of play.

## Run Locally

### Requirements

- Node.js 18 or newer
- npm

### Install and start

```bash
npm ci
npm start
```

Open [the game](http://localhost:3000) and choose **Create Room** or **Join Room**. The host picks **Station Core** or **Outpost Ring** in the lobby. Share the room code with the other players; a round requires at least four players.

Set `PORT` to run the server on a different port:

```powershell
$env:PORT = "8080"
npm start
```

## Test And Verify

Run the fast baseline suite:

```bash
npm test
npm run check:syntax
```

Install Chromium once for browser tests:

```bash
npx playwright install chromium
```

Start the game with `npm start` in one terminal, then run the live UI test in another:

```bash
npm run test:ui
```

This runs a four-player round, exercises the controls for all ten task types, checks mobile layouts and rendered text contrast, and saves screenshots to a temporary directory. Set `UI_SCREENSHOT_DIR` to choose the capture directory.

Run `npm run test:spatial` to verify movement and interactions on both maps against an isolated multiplayer server.

Run multiplayer and feature coverage with the server running:

```bash
npm run test:smoke
npm run test:full-flow
npm run test:features
npm run test:tasks
npm run test:reconnect
npm run test:evidence
```

## Configuration

Gameplay defaults live in [server/utils/Constants.js](server/utils/Constants.js). Hosts can configure parasite count, tasks per human, map, role variants, kill cooldown, meeting duration, voting duration, and anonymous voting for a new room.

Room interactions use authoritative interior positions and clear lines around equipment. Select a nearby crew member directly to attack or protect; attacks never auto-fire after walking. Bodies retain death positions. Tasks, repairs, inspection, cameras, emergency calls, sabotage consoles, vents and exits require their actual station. Work and exit controls can guide the player to that location. Cameras retain remote feed selection at the Security console; voting and radio remain phase/communication systems.

`PARASITE_DATA_DIR` selects an alternate persistence directory for an isolated development or test server; the default is the repository's `data` directory.

| Setting | Default |
| --- | --- |
| Players per room | 4-10 |
| Task cooldown | 3 seconds |
| Kill cooldown | 45 seconds |
| Meeting duration | 30 seconds |
| Voting duration | 20 seconds |
| Evidence lifetime | 60 seconds |

For rapid local evidence testing, set `PARASITE_BODY_DECAY_MS` to a value no lower than `1000` before starting the server.

```powershell
$env:PARASITE_BODY_DECAY_MS = "5000"
npm start
```

## Project Layout

```text
parasite/
|-- server.js
|-- public/
|   `-- index.html
|-- views/
|   |-- screens/
|   |-- game/
|   |-- meeting/
|   |-- dialogs/
|   `-- shared/
|-- server/
|   |-- core/
|   |-- systems/
|   |-- rooms/
|   |-- state/
|   `-- PersistenceManager.js
|-- scripts/
`-- *_test.js
```

`public/index.html` holds the document shell. Edit individual screens in `views/screens` and their panels in `views/game` or `views/meeting`. The server assembles these views for `/` and `/index.html`. Local edits appear on refresh. Production assembles the page once per process.

## Architecture And Safety

The browser client communicates through Socket.IO with a Node.js edge server. Room-affinity routing keeps each match on one worker-thread engine. The server validates socket ownership, room IDs, player names, game phase, and action targets before updating game state.

Active rooms are persisted to `data/game_state.json` for restart recovery, and disconnected players receive a short reconnect grace period. Player-originated chat and display values are escaped before browser rendering.

For an internet-facing deployment, add authentication, rate limiting, trusted Socket.IO origins, HTTPS, centralized persistence, monitoring, and an operations policy before accepting untrusted public traffic.

## License

Released under the [MIT License](LICENSE).
