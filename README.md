# PARASITE

PARASITE is a real-time browser social-deduction game set aboard a failing space station. Create a private room, bring together four to fifteen players, discover your role, and survive the round through tasks, deception, meetings, votes, and sabotage.

It is built with Node.js, Express, Socket.IO, worker-thread game engines, and vanilla HTML, CSS, and JavaScript.

**Station Core** connects each of the six rooms directly to the other five. **Outpost Ring** connects neighboring rooms in a loop. A round opens on the deck. Approach a pressure door and use it to travel, or select a neighboring room on the map. The server controls arrival and checks the distance to every interaction.

Mission opens beside the map; Evidence and Chat have their own controls. During a round, open **Actions > Mission menu** to reach **Sound and appearance**. The Abyss, Spore and Cinder palettes persist locally, and animations respect the system reduced-motion preference.

## Pressure passages

[Browse the twelve floor plans, compare builds and review a round](docs/phase4/README.md)

![Reactor on the perimeter station](docs/phase4/after.webp)

Try **Training bay** on the entry screen for a private rehearsal. The create screen offers three optional presets. Press **H → Flight controls** on the deck to choose the camera, stick size, handedness and interaction key. A wide lens gives more context. Use the close lens for small displays.

- Tap a hatch or approach it and press **E**. **W / S** change lanes in transit. Enter the illuminated strip between 12% and 62% of the crossing to reduce the next two-second room cooldown by one second. **A** turns you back before 70%. Touch controls are below the passage.
- In rounds with at least four tasks per human, a MedBay scan can turn into a sealed sample. Deliver it at the Lab specimen tank for a single task credit. Losing a carrier transfers unfinished work under the usual redistribution rules.
- A second crew member repairing the same fault increases the work rate to 1.5× while both are present. The bonus does not stack. Reach the control before the deadline. The engineer still starts from a shorter two-second repair.
- During lights out, use the emergency lighting to reach the Lab. Task starts no longer fail randomly. A parasite can open a local decoy at a matching station through the task panel.
- Filter evidence by text or source, star a clue and select it during discussion to draft a quotation in an empty input. Only Send publishes a message. Bookmarks expire on reload. Confirm your choice in the voting dialog.

## Flight deck

[Explore all six rooms, compare the doors and review mobile controls](docs/flight/README.md)

![A full-screen laboratory with crew, equipment and minimal controls](docs/flight/station_core-Lab.webp)

Choose **Suit** on the title screen to preview a helmet, visor, pack and chest mark. Equip your selection before creating or joining. Your device remembers it. The server validates four digits and shares them in the public roster. Crew colors are assigned by seat. Suits have no gameplay effects.

![The main menu and infected orbital station](docs/orbital/entry-desktop.webp)

Choose **Create Room** and set **Capacity & timing** before sharing the six-character code. Other players can paste a code with spaces or a hyphen into **Join Room**. Names must be distinct within the room, even when capitalization differs. Automatic assignment uses one parasite for 4–6 players, two for 7–9, three for 10–12 and four for 13–15. A manual selection needs more humans than parasites at launch.

![The Outpost Ring with a highlighted current room and connected routes](docs/orbital/gameplay-desktop.webp)

## Deck controls

| Input | Effect |
| --- | --- |
| WASD or arrows | Walk while held. Click or tap the floor for pathfinding. |
| E | Use the nearest available station or hatch. Repairs take priority. |
| V | Cycle between nearby interactions. |
| Tab | Switch between the deck and the map when the floor or room is focused. |
| C / Enter | Open chat / send. |
| T / P / Q | Tasks / crew / evidence. Pin a task in the task list for a route marker. |
| R / F | Report a nearby body / use a role control when available. |
| Space | Use the selected interaction as a human or attack a valid target as a parasite. |
| H / Esc / M | Actions / dismiss or open the mission menu / mute. |

On touch screens, drag the stick and tap a station, hatch or nearby crew member. The room name opens the map. Tap the three dots for Chat, Tasks, Crew, Evidence or Flight controls. Change the stick side and opacity, keep shortcuts visible, fade the HUD or choose E, G, X or Z for use. Fullscreen is available from Actions when supported by the browser. The mission clock keeps running while a menu is open.

In **Sound and appearance**, enable **Low graphics** to simplify backgrounds, shadows and motion, or **Reduce motion** to keep the graphics without decorative movement. Preferences stay on this device. System reduced motion is respected independently.

**Quality** offers Auto, Low, Medium, High and Ultra. Use separate Ambient and Effects levels under the master volume. Reduced Audio silences room ambience. High contrast, pattern cues, larger text and controls, reduced flashing, lighting, particles and parallax can be adjusted independently.

Drag a wire or select two sockets with taps or keyboard input. Hold actions stop on focus loss. After a round, open **Review events** and scrub the log or filter by event type.

## What Players Can Do

- Create or join private rooms for 4–15 players (default limit 10).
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
node --test station_regression_test.js orbital_regression_test.js
node asset_budget_test.js
```

Install Chromium once for browser tests:

```bash
npx playwright install chromium
```

Start the game with `npm start` in one terminal, then run the live UI test in another:

```bash
npm run test:ui
node orbital_ui_test.js
node flight_test.js
node --test expedition_test.js
node expedition_ui_test.js
node operations_live_test.js
node crew_profile.js
node touch_controls_test.js
node --test steering_test.js
node asset_budget_test.js
node wire_resize_test.js
node hold_focus_test.js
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

Gameplay defaults live in [server/utils/Constants.js](server/utils/Constants.js). Hosts can configure crew capacity, parasite count, tasks per human, map, role variants, kill cooldown, meeting duration, voting duration, and anonymous voting for a new room.

Room interactions use authoritative interior positions and clear lines around equipment. Select a nearby crew member directly to attack or protect; attacks never auto-fire after walking. Bodies retain death positions. Tasks, repairs, inspection, cameras, emergency calls, sabotage consoles, vents and exits require their actual station. Work and exit controls can guide the player to that location. Cameras retain remote feed selection at the Security console; voting and radio remain phase/communication systems.

`PARASITE_DATA_DIR` selects an alternate persistence directory for an isolated development or test server; the default is the repository's `data` directory.

| Setting | Default |
| --- | --- |
| Crew limit | 10 (adjustable from 4 to 15) |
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

`public/js/habitat.js` paints the static Canvas deck. `deck-art.js` supplies SVG machinery and `room-interior.js` synchronizes actors and the interactive layer. `pilot.js` follows the player and routes input. `public/css/walk.css` positions the HUD outside the world transform. The client and server both use `room-paths.js` for collision and reach. Static room previews are cached by map and room. Player positions, roles and live tasks stay outside that cache. The client uses elapsed time for discussion, voting and ability countdowns while the engine controls phase transitions. The reactor warning and saved deadline both use the same 45-second timer.

## Architecture And Safety

The browser client communicates through Socket.IO with a Node.js edge server. Room-affinity routing keeps each match on one worker-thread engine. The server validates socket ownership, room IDs, player names, game phase, and action targets before updating game state.

Active rooms are persisted to `data/game_state.json` for restart recovery, and disconnected players receive a short reconnect grace period. Player-originated chat and display values are escaped before browser rendering.

For an internet-facing deployment, add authentication, rate limiting, trusted Socket.IO origins, HTTPS, centralized persistence, monitoring, and an operations policy before accepting untrusted public traffic.

## License

Released under the [MIT License](LICENSE).
