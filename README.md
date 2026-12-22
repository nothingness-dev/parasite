# PARASITE

PARASITE is a real-time browser social-deduction game set aboard a failing space station. Create a private room, bring together four to fifteen players, discover your role, and survive the round through tasks, deception, meetings, votes, and sabotage.

Open a private **Training bay** or gather a crew. The game runs on Express, Socket.IO and Node worker threads with a Vite client, strict TypeScript modules, a PixiJS 8 deck and HTML controls. All game assets ship locally. Players only need a browser.

[Install](#run-locally) · [Controls](#deck-controls) · [Rules](#roles) · [Gallery and verification](docs/station-gallery/README.md) · [Architecture](#project-layout)

**Station Core** gives all six sectors direct pressure links. **Outpost Ring** has a perimeter route and a powered Security–Communications bridge. Walk to a hatch or choose a route. The server checks gates, arrival times, reach and obstacles.

**Missions**, **Crew**, **Evidence** and **Chat** float over the play area. Use **Actions → Flight controls** to swap sides, change mobile reading height or choose another map key. Opening a panel preserves the map transform. Online time continues while menus are open.

## Station consoles

![Two station cutaways](docs/station-gallery/atlas.webp)

On the station map, hover or focus a connected sector to preview travel. Roll the wheel over the destination to zoom around it. Drag to pan, or use the arrow buttons, **Center on your sector** and **Reset map**. Use **Routes** to compare known connections, sealed doors and trip times. The hatch is still a physical location. Your character walks up to it before the crossing starts.

The magenta grilles and dashed service ducts are private to living parasites with vent access on Outpost Ring. The button names the destination. The server checks your current position and the open route. A witness may learn about a disturbance without learning your destination from that clue.

**How to play** scrolls inside the briefing. Use Tab to reach its chapters, then Page Down or End. **Settings** opens the audio mixer. Select Display, Controls, Accessibility or Privacy for more options. Changes preview immediately and are saved as you edit. Cancel restores the opening values. Done and Escape keep edits. Masking the lobby code changes its appearance only. Copy still copies the real code.

**Chat** has side and size controls. **Actions → Notifications** recalls recent feedback for this play phase. In a hearing, switch between **Table** and **List**. Wide screens start with the portrait table. **Review clues** inserts a selected observation into your draft. Read it before sending. Private notes stay in the current tab.

## Instrument practice

Choose **Training bay → Practice instruments** to rehearse without sending actions to the server. Select a station and use **New order** to try a different setup. The same controls work with keyboard, mouse and touch. Use arrow keys for the dials. In a live round, the server creates an attempt and checks the submitted solution, seat, station, phase and reach. A cancelled attempt cannot be reused.

| Device | Objective |
| --- | --- |
| Wires | Apply the relay swap, join jacks to shapes by dragging or selecting both ends, then test. Reselect a jack to disconnect it. |
| Memory | Follow two tapes. The second may run in reverse. Replay repeats the current tape. |
| Code | Read three tags in order and append the units digit of their sum. |
| Reboot | Test the fuses, disconnect the faulty one and use a healthy feed. |
| Stabilize | Balance drive and cooling. Hold the requested power and safe heat for 1.2 seconds. |
| Calibrate | Turn mirror A until the beam reaches the first sensor. Align B and receive the beam. |
| Scan | Scan the highest peak, isolate both neighbours and seal it. Deliver a marked sample to Lab. |
| Encrypt | Infer the shift from two examples. Swap blocks in pairs, then encode. |
| Cleanse | Close the spiked source before clearing colonies. Bleed the line after disturbing a mineral. |
| Restore | Clear channel noise, match frequency and phase, then lock the receiver. |

## From a fallen suit to the verdict

[Follow the same pilot through the scan and inspect the test captures](docs/station-gallery/README.md#death-quarantine-and-judgement)

Select a fallen pilot to approach and report. A Janitor can clean an unreported suit once. In a hearing, search your observations and copy a clue into the draft before sending. Crew discussion is included as claims in the final review. The host can hide the ejected team independently of vote totals. After the match, **Truth Timeline** supports stepping, speed control, participant filters and recorded sectors.

## Pressure passages

[Browse the twelve floor plans and follow a round](docs/station-gallery/README.md)

![Reactor on the perimeter station](docs/station-gallery/after.webp)

Try **Training bay** on the entry screen for a private rehearsal. The create screen offers three optional presets. Press **H → Flight controls** on the deck to choose the camera, stick size, handedness and interaction key. A wide lens gives more context. Use the close lens for small displays. Move **Zoom** to select a manual lens between 84% and 135%. The room boundary still limits how far you can zoom out. **Center on crew** resets the camera without moving your pilot.

Open **Suit** on the landing screen or in the room lobby. Compare the portrait with the deck-size preview, inspect all four directions, and test the existing stride under normal, emergency or low lighting. **Store** writes one of three local presets. **Recall** and **Reset** only change the draft; **Cancel** discards it. Choose **Equip suit** to apply it. A lobby equip is confirmed after the server saves it. Your assigned crew seat determines your color and non-color stripe pattern, and stays consistent when other players leave or you reconnect.

In the private sabotage console, the orange bracket marks the repair room. The network uses the current map and shows no player locations. Crew chat and requests for help are unavailable during a communications outage. Team repair reports the current rate from the server. An acknowledgement only releases the input lock. Ability charges, strikes, cooldowns and task credit require a server result.

- Tap a hatch or approach it and press **E**. **W / S** change lanes in transit. Enter the illuminated strip between 12% and 62% of the crossing to reduce the next two-second room cooldown by one second. **A** turns you back before 70%. Touch controls are below the passage.
- In rounds with at least four tasks per human, a MedBay scan can turn into a sealed sample. Deliver it at the Lab specimen tank for a single task credit. Losing a carrier transfers unfinished work under the usual redistribution rules.
- A second crew member repairing the same fault increases the work rate to 1.5× while both are present. The bonus does not stack. Reach the control before the deadline. The engineer still starts from a shorter two-second repair.
- During lights out, use the emergency lighting to reach the Lab. Task starts no longer fail randomly. A parasite can open a local decoy at a matching station through the task panel.
- Use **Evidence → Notes** to separate sightings, secondhand claims and theories. Notes stay in this document and disappear at round end or reload. Filter evidence by text or source, star a clue and select it during discussion to append a quotation to your draft. Only Send publishes a message. Bookmarks expire on reload. Confirm your choice in the voting dialog.
- Use **Open routes** for a text list of nearby stations, bearings, gates, fastest known passage times and blocked destinations. Select a destination to take the first gate. The route excludes walking, cooldowns and waits.
- During an emergency, approach its console to request help from Actions. This broadcasts your name and station once per emergency. A parasite can send the same signal. Communications failure disables the call.
- On powered crossings, watch for nearby travelers. The pressure cabin protects everyone inside. Turning back uses the original deadline. A lock blocks new departures.

## Flight deck

[Pressure doors](docs/station-gallery/gates.webp) · [Touch controls](docs/station-gallery/phone.webp) · [Camera and HUD settings](docs/station-gallery/interface.webp)

![Outpost Ring laboratory, specimen station and pressure door](docs/station-gallery/outpost_ring-Lab.webp)

Choose **Suit** on the title screen to preview a helmet, visor, pack and chest mark. Equip your selection before creating or joining. Your device remembers it. The server validates four digits and shares them in the public roster. Crew colors are assigned by seat. Suits have no gameplay effects.

![Main menu, room creation, lobby and private role reveal](docs/station-gallery/launch.webp)

Choose **Create Room** and set **Capacity & timing** before sharing the six-character code. Other players can paste a code with spaces or a hyphen into **Join Room**. Names must be distinct within the room, even when capitalization differs. Automatic assignment uses one parasite for 4–6 players, two for 7–9, three for 10–12 and four for 13–15. A manual selection needs more humans than parasites at launch.

![Station map, radio, tasks and crew roster](docs/station-gallery/crew.webp)

## Deck controls

| Input | Effect |
| --- | --- |
| WASD or arrows | Walk while held. Use the touch stick on mobile. Floor clicks and mouse drags do not steer. |
| E | Use the nearest available station or hatch. Repairs take priority. |
| V | Cycle between nearby interactions. |
| Tab | Switch between the deck and the map when the floor or room is focused. |
| C / Enter | Open chat / send. |
| T / P / Q | Tasks / crew / evidence. Pin a task in the task list for a route marker. |
| R / F | Report a nearby body / use a role control when available. |
| Space | Use the selected interaction as a human or attack a valid target as a parasite. |
| H / Esc / M | Actions / dismiss or open the mission menu / mute. |

In **Flight controls → Customize keyboard**, assign letters to individual commands. Conflicts are rejected. Use the separate E/G/X/Z interaction selector and Tab/B/N/button-only map selector. The default Tab shortcut applies on the world. Inside forms and dialogs, use Tab and Shift+Tab for focus. Letter shortcuts can be disabled. Choose **Press to start / stop** for hold actions. Use **Local cues** for short timestamped captions, and **Stop effects** to suppress decorative animation.

Both stations use 1392 × 696 rooms. A mouse can activate nearby equipment without steering your crew member. Walk into range first, or focus a destination with the keyboard and press Enter to approach it.

On touch screens, drag the stick and tap a station, hatch or nearby crew member. The room name opens the map. Tap the three dots for Chat, Tasks, Crew, Evidence or Flight controls. Change the stick side and opacity, keep shortcuts visible, fade the HUD or choose E, G, X or Z for use. Fullscreen is available from Actions when supported by the browser. The mission clock keeps running while a menu is open.

In **Sound and appearance**, enable **Low graphics** to simplify backgrounds, shadows and motion, or **Reduce motion** to keep the graphics without decorative movement. Preferences stay on this device. System reduced motion is respected independently.

**Quality** offers Auto, Low, Medium, High and Ultra. Use separate Ambient, Music and Effects levels under the master volume. Reduced Audio silences room ambience. High contrast, pattern cues, larger text and controls, reduced flashing, lighting, particles and parallax can be adjusted independently.

Drag a wire or select two sockets with taps or keyboard input. Hold actions stop on focus loss. After a round, open **Review events** and scrub the log or filter by event type. A diamond marks the recorded sector, including the target sector for a camera check. Unlocated events clear the diagram.

Select **Play again with crew** within five minutes. Every connected player must agree, with at least four present. Withdraw before the last agreement to cancel your vote. Disconnected players are excluded. The next lobby keeps the room code, settings, names and suits. Each participant gets a fresh ID. Recheck the parasite count before starting with a smaller group. Ordinary lobby readiness is advisory.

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

Distances are world units measured by the server, independent of screen zoom. Shared human and parasite actions apply to their variants. Reach also requires a clear segment to the target.

| Role | Action and reach | Timing or cost | Information and response |
| --- | --- | --- | --- |
| Human | Task or repair 100, report 105, meeting 95 | 3 s task cooldown, 4 s solo repair | Report before cleanup or decay. Contributing to a repair can expose your position. |
| Medic | Shield another living player within 90 | One use per round | The next hit consumes the shield. The saved player learns where it happened. |
| Detective | Inspect the local console within 100 | One use per round | Up to six recent visits. A visit alone proves no attack. Blackout interrupts surveillance. |
| Engineer | Repair within 100 | 2 s solo, assistance available | Leaving the panel can interrupt work. No role is required to repair. |
| Parasite | Attack 78, sabotage 100, Ring vent 90 | Host kill cooldown (45 s default), 45 s sabotage cooldown | Shields, witnesses and reports can foil a kill. Decoy instruments give no task credit. |
| Alpha | Same attack reach | Half the configured kill cooldown | Same witness and shield rules |
| Janitor | Clean an unreported body within 90 | Once per round | An earlier report prevents cleanup. Earlier observations survive. |

Security cameras require range 100 at the Security console. They show up to five recent visits, with a 15 s cooldown. A pressure hatch requires range 85. A blackout restricts living observers to an unobstructed radius of 165, suppresses cabin contacts and disables cameras. The server sends sampled positions during darkness.

| Failure | Duration | Console | Decision |
| --- | --- | --- | --- |
| Lights | 15 s | Lab | Restore visibility and bridge power or continue on the rim |
| Doors | 10 s | Security | Repair or wait for release |
| Reactor | 45 s | Reactor | Work alone or expose your position to call help before meltdown |
| Communications | 20 s | Communications | Repair or wait. Check the draft channel before sending |

## Maps

| Map | Passage time | Special feature |
| --- | --- | --- |
| Station Core | 3 s direct | Every room has five exits |
| Outpost Ring | 3.4 s per rim link, 5.2 s bridge | Security to Communications takes 10.2 s around the rim. Parasites can vent between Reactor/MedBay and Lab/Storage. |

## Run Locally

### Requirements

- Node.js ^20.19.0 or >=22.12.0 (tested with Node 24)
- npm

### Install and start

```bash
npm install
npm start
```

Open [the game](http://localhost:3000) and choose **Create Room** or **Join Room**. The host picks **Station Core** or **Outpost Ring** in the lobby. Share the room code with the other players; a round requires at least four players.

Both `npm start` with development dependencies and `npm run dev` build before starting. Restart after TypeScript changes. There is no separate development server or hot reload connection.

For a reproducible installation use the lockfile. Keep the generated `public/build` directory with the runtime sources. In a POSIX shell run

```bash
npm ci
npm run typecheck
npm run build
npm run test:budget
npm ci --omit=dev
NODE_ENV=production npm start
```

Reinstall development dependencies before rebuilding or testing. Set `PORT` to use another port.

```powershell
$env:PORT = "8080"
npm start
```

## Test And Verify

Use an isolated data directory. Some integration tests start their own processes. Run the following in a development installation with the server stopped.

```bash
npm ci
npm run build
npm run check:syntax
npm test
npm run test:budget
npm run test:handover
node tests/orders.cjs
npx playwright install chromium firefox
PARASITE_DATA_DIR="$(mktemp -d)" npm start
```

With the local server running, open another terminal in the project directory.

```bash
export TEST_SERVER_URL=http://127.0.0.1:3000
npm run test:smoke
npm run test:features
npm run test:evidence
npm run test:reconnect
npm run test:full-flow
npm run test:spatial
npm run test:operations
npm run test:witness
npm run test:ui
npm run test:deck
PANEL_MOTION=1 PANEL_CYCLES=1 npm run test:deck
npm run test:flight
npm run test:instruments
npm run test:access
node tests/scroll.cjs
node tests/console.cjs
node tests/bench-live.cjs
node tests/latency.cjs
node tests/cycles.cjs
BROWSER=firefox node tests/scroll.cjs
PROFILE_RUNS=3 PROFILE_MAP=outpost_ring PROFILE_MODE=moving node crew_profile.js
BROWSER=firefox node tests/access.cjs
npm run profile
PROFILE_MAP=outpost_ring npm run profile
```

For profiling, run one server and one browser workload at a time. Repeat on `station_core`. Available modes are `moving`, `idle`, `crowd` (moving peers, observer stationary), `panel` and `crisis` (local reactor display fixture). Each sample runs for at least 30 seconds. The profiler measures animation frame intervals, keydown to the next animation callback, DOM size, heap after collection and WebSocket traffic. The callback measurement excludes display latency. HTTP counters are cumulative over the lifetime of the page. Only the WebSocket counters reset between samples. The latency test delays incoming walk events on a local connection. The cycles test uses a local display fixture and Chromium counters.

The client reuses synthesized sound buffers. Master volume controls the mix. Adjust ambience, music and effects individually in Settings. Reduced Audio softens the presentation. Use **Test hatch** to check the output after a user gesture. Reduced motion and low graphics limit decorative animation. On hardware without WebGL 2 the deck uses a canvas surface. Automatic quality also suppresses decorative motion on that surface.

Set `UI_SCREENSHOT_DIR` to a disposable directory outside the project for captures. Use synthetic players and a local room. [See the measured results and remaining coverage gaps](docs/station-gallery/README.md#verification).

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
| Reveal ejected team | On |

For rapid local evidence testing, set `PARASITE_BODY_DECAY_MS` to a value no lower than `1000` before starting the server.

```powershell
$env:PARASITE_BODY_DECAY_MS = "5000"
npm start
```

## Project Layout

| Location | Ownership |
| --- | --- |
| `server.js`, `server/engine.js` | Socket routing, worker affinity, session checks, authoritative deadlines and state transitions |
| `client/ship.ts`, `client/navigation/atlas.ts` | Raster station cutaway, focusable controls, zoom and pan |
| `client/console.ts`, `client/console.css`, `client/chamber.ts` | Radio, meeting review, notifications, settings and shared surfaces |
| `public/js/bench.js`, `server/Bench.js` | Seeded work orders, accessible controls and server answer checks |
| `server/core`, `server/rooms`, `server/state`, `server/systems` | Game state, phases, lobby, seats, role and task assignment, votes and faults |
| `server/Visibility.js`, `server/Operations.js`, `server/PersistenceManager.js` | Per-recipient world views, passage and repair rules, versioned saves |
| `public/index.html`, `views/`, `server/game-page.js` | Document shell, screens, panel templates and Vite manifest resolution |
| `client/game.ts`, `client/network/`, `client/navigation/` | Typed integration boundary, readiness, visible travelers, weighted routes and text navigation |
| `client/access/`, `client/ui/`, `client/style.css` | Keyboard preferences, local notes, signals and panel layout |
| `client/render/`, `public/js/habitat.js`, `public/js/deck-art.js` | Lazy PixiJS floor, circuit lights, Canvas fallback and SVG machinery |
| `public/js/room-paths.js`, `server/utils/Constants.js` | Shared movement, footprints and reach, authoritative graph and timings |
| `public/js/client.js`, `pilot.js`, `room-interior.js`, `instruments.js`, `sound.js` | Existing session UI, camera and input, actors, instrument behavior and Web Audio |
| `tests/`, root test scripts, `scripts/` | Browser and protocol checks, existing suites, launch and movement helpers |
| `docs/station-gallery/` | Stable gallery links, outside the served asset tree |

Only a successful WebGL2 frame hides the underlying floor. Low quality, unavailable WebGL2 or context loss exposes the Canvas deck. A restored context reuploads the current floor. Actors, interactive controls, camera transforms and much of the original application still use DOM, SVG and JavaScript. TypeScript coverage is incremental.

## Architecture And Safety

The browser client communicates through Socket.IO with a Node.js edge server. Room-affinity routing keeps each match on one worker-thread engine. The server validates socket ownership, room IDs, player names, game phase, and action targets before updating game state.

Active rooms are persisted to `data/game_state.json` for restart recovery, and disconnected players receive a short reconnect grace period. Player-originated chat and display values are escaped before browser rendering.

For an internet-facing deployment, add authentication, rate limiting, trusted Socket.IO origins, HTTPS, centralized persistence, monitoring, and an operations policy before accepting untrusted public traffic.

## License

Released under the [MIT License](LICENSE).

## Interface and stability review

Open **Hall** beside Mark ready to move on the assembly floor with arrows or direction buttons. Each step moves one square. The roster remains available without walking. Suit changes apply to the lobby. The host can return to the settings terminal or launch with the same server checks as the roster.

Use **Q** to review evidence. Full, Fold and Half change the reading area. Room links appear only when an observation includes an explicit room on this map. The link opens the map without requesting travel. Notes can reference a crew member. The newest 100 observations are retained. Stars follow their entries in memory, and private notes end on reload, exit or round end. Use **Draft** on the radio to insert a phrase or a recent quote. Review it before sending.

In **Flight controls**, lobby privacy masks roster names and the code and starts the briefing concealed. This setting does not anonymize the rest of the game. With a standard gamepad, use the left stick for motion, D-pad for focus, A for activation, B to cancel and Y for actions. Use native text entry for names and messages.

[Review checks, measurements and limitations](docs/interface-review.md) · [Screenshots](docs/station-gallery/README.md#interface-review)
