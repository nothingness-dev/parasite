# PARASITE · Pressure passages

[Controls and rules](../../README.md) · [Earlier flight deck](../flight/README.md) · [Original hatch reference](../flight/door-before.webp)

All captures use local test identities. Contact sheets group browser screenshots with aspect-preserving downscaling. The game never requests this directory.

## Before and after

[Old Reactor](before.webp) · [New Reactor](after.webp) · [Lab comparison](compare.webp)

![Outpost Lab with old and new gameplay above the equivalent inspection views](compare.webp)

The left column uses commit `99d0fc1` and the right column uses this revision. The upper pair uses the ordinary camera in a two-person fixture. Below, one test character and a fixed 1200 × 600 inspection transform expose the same physical extent. The room geometry changes between versions. The inspection transform is for review only.

## Deck atlas

Each sheet contains a complete plan and a normal two-person view on top, then the station approach and one doorway below. These are deterministic room fixtures. The two maps have separate placements. Both use the same collision shapes, station indices and access rules as the server.

| Sector | Direct routes | Perimeter loop | Inspect |
| --- | --- | --- | --- |
| Biology | [Lab](station_core-Lab.webp) | [Lab](outpost_ring-Lab.webp) | Specimen tank, vents beside the vials, delivery point |
| Fusion | [Reactor](station_core-Reactor.webp) | [Reactor](outpost_ring-Reactor.webp) | Circular core, couplings attached to the new center |
| Control | [Security](station_core-Security.webp) | [Security](outpost_ring-Security.webp) | Monitor banks and rack clearance |
| Freight | [Storage](station_core-Storage.webp) | [Storage](outpost_ring-Storage.webp) | Crate stencils and floor stops |
| Triage | [MedBay](station_core-MedBay.webp) | [MedBay](outpost_ring-MedBay.webp) | Bed lighting and the medical console |
| Relay | [Communications](station_core-Communications.webp) | [Communications](outpost_ring-Communications.webp) | Antenna sweep, offset service feeds |

[Hatches on all four walls](gates.webp) show closed, open and locked states from left to right. [Suit directions](suits.webp) use scripted poses. [Turn, charge and arrival](pressure.webp) come from a live local transfer.

## Round record

| Capture | Origin |
| --- | --- |
| [Entry, creation, lobby and private reveal](launch.webp) | Local browser round |
| [Suit fitting, settings, boarding and join](access.webp) | Local controls and test lobby |
| [Training circuit](drill.webp) | Isolated tutorial |
| [Map, chat, tasks and roster](crew.webp) | Local browser round |
| [Evidence, discussion, vote and ejection](trial.webp) | Same four clients, including a discussion reload |
| [Human victory and timeline](rescue.webp) | Local browser round |
| [Ghost and janitor](outcomes.webp) · [Parasite victory and review](breach.webp) | Scripted roles and outcome |
| [Mobile overlays](phone.webp) · [Ultrawide](display.webp) · [HUD and controls](interface.webp) | Live local sessions with emulated devices |
| [Lights, doors, reactor and comms](crisis.webp) · [Repair and objective pin](assistance.webp) | Scripted emergency and progress states |
| [Memory, keypad, wires, reboot, tuning and mirrors](panels.webp) · [Scan, delivery, decontamination, encryption and stabilization](samples.webp) | Instrument fixtures with real inputs and an intercepted completion callback |

## Implementation notes

`room-paths.js` owns the footprints and the two navigation graphs are defined in `Constants.js`. A shared point and wall orientation determine the hatch anchor and arrival. `habitat.js` paints fixed detail once per room. `deck-art.js` fits rigid mechanisms uniformly and uses independent service panels to fill the shell. `pilot.js` clamps a single zoom to the scene and snaps the final translation to physical pixels. Local development on localhost or 127.0.0.1 supports `?geometry=1` to outline machine footprints.

The server assigns a passage ID, launch time, destination and fixed deadline. Core takes 3 seconds, Ring 3.4. The traveler occupies an isolated pressure cabin. Opposing travelers cannot see or attack each other, and no work or body interaction takes place inside. A return uses the same deadline. A lock blocks new departures and an accepted route keeps its destination. Saved transfers keep their own deadlines. A late repair cannot defeat an expired reactor.

`expedition_test.js` checks route access, sliding, deadline order and delivery accounting. `operations_live_test.js` runs two eight-client crews. `expedition_ui_test.js` measures the rendered SVG axes and tests the drill. `flight_test.js` exercises travel and 19 viewport sizes. `crew_profile.js` prints elapsed time, frame count, median, p95, p99, DOM size, combined WebSocket payload bytes and heap after explicit collection. Start a disposable local server and set `TEST_SERVER_URL` for the browser and live tests. Use `UI_SCREENSHOT_DIR` to save local captures.

## Coverage limits

The footage is local Chromium output. Synthetic steering is not a mobile GPU benchmark. The overview intentionally disables the camera transform. The training bay simplifies reporting and voting. The vote dialog, private clue stars and profile settings are local UI. There is no shared corridor combat, synchronized rematch, map replay or persistent clue notebook in this version. Device-specific browser zoom, hardware keyboards on phones, full assistive technology coverage and degraded internet conditions need separate testing.
