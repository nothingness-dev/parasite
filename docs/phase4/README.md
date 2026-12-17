# PARASITE · Station field guide

[Controls and rules](../../README.md)

All captures use local test identities. Contact sheets group browser screenshots with aspect-preserving downscaling. The game never requests this directory.

![Reactor on the perimeter station](after.webp)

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
| [Evidence, discussion, vote and ejection](trial.webp) | Four clients, including a discussion reload |
| [Human victory, sector review and rematch](rescue.webp) | Local browser round |
| [Ghost and janitor](outcomes.webp) · [Parasite victory and review](breach.webp) | Scripted roles and outcome |
| [Mobile overlays](phone.webp) · [Ultrawide](display.webp) · [HUD and controls](interface.webp) | Live local sessions with emulated devices |
| [Lights, doors, reactor and comms](crisis.webp) · [Repair and objective pin](assistance.webp) | Scripted emergency and progress states |
| [Memory, keypad, wires, reboot, tuning and mirrors](panels.webp) · [Scan, delivery, decontamination, encryption and stabilization](samples.webp) | Instrument fixtures with real inputs and an intercepted completion callback |

## Implementation notes

`room-paths.js` owns the footprints and the two navigation graphs are defined in `Constants.js`. A shared point and wall orientation determine the hatch anchor and arrival. `habitat.js` paints fixed detail once per room. `deck-art.js` fits rigid mechanisms uniformly and uses independent service panels to fill the shell. `pilot.js` clamps a single zoom to the scene and snaps the final translation to physical pixels. Local development on localhost or 127.0.0.1 supports `?geometry=1` to outline machine footprints.

## Crossings and witnesses

A Core link takes 3 s. Ring rim links take 3.4 s and the powered bridge takes 5.2 s. The bridge closes to new travel in a blackout. Lanes and turns use server time. Turning back before 70% retains the original deadline. There is no indefinite stop. Meeting transitions cancel travel. A lock blocks new departures while accepted transfers keep their deadlines. The pressure cabin protects its occupants from attacks, body interaction and work.

A living traveler can see the names and lanes of other living passengers within 24% of the same crossing, including those coming the other way. A blackout suppresses these contacts. On deck, the server restricts blackout visibility by distance and line of sight. A report reveals the public clue. The private truth record stays on the server until the verdict.

The review marks only sectors recorded by the engine. A camera event refers to the observed sector. Events without a location render text with no marker. No route is inferred between observations. After the round, the connected crew can agree to return to a fresh lobby. Votes are scoped to a connection and are deliberately volatile across a restart.

## Verification

The comparison uses [the original main revision](https://github.com/nothingness-dev/parasite/tree/4b4bf3282121c39ab2a041e48738a3493b247c77). All rooms, names, browser profiles and test saves are disposable. The gallery keeps its existing directory so links remain stable.

| Area | Evidence | Scope |
| --- | --- | --- |
| Panel geometry | [panels.cjs](../../tests/panels.cjs) | At 1440 × 900 the previous Missions and Crew sidebar cost 402 CSS px. Evidence showed no corresponding shift. Current maximum measured change was 0 px in room and map views, both panel sides, 1440 × 900 and 390 × 844. Six overlays, 20 cycles each with reduced motion, plus an animated pass. |
| Navigation | [routes.cjs](../../tests/routes.cjs) | Reciprocal gates, landing clearance, bridge outage, door detour, transit sight, solo repair margin. |
| Player privacy | [visibility.cjs](../../tests/visibility.cjs) and [witness.cjs](../../tests/witness.cjs) | Two live five-player rounds. MedBay, blackout, local versus distant observations, report, discussion reconnect, ejection, final location, duplicate consent, withdrawal and second role assignment. |
| Browser round | [ui_redesign_test.js](../../ui_redesign_test.js) | 50 checks, including a live four-client verdict and opt-in rematch, cleared history, rendered text samples and instrument controls. No page exceptions in this run. Instrument fixtures intercept success. |
| Input | [access.cjs](../../tests/access.cjs), [chat.cjs](../../tests/chat.cjs) | Chromium and Firefox checked control visibility at 19 sizes from 320 × 568 to 5120 × 1440. Rebinding, route detour, focus and timeline filtering were checked at desktop size. Delayed chat acknowledgements use simulated event delays. |
| Rendering | [expedition_ui_test.js](../../expedition_ui_test.js), [flight_test.js](../../flight_test.js) and panel test | Six rooms per map, representative DPR 1, 1.25, 1.5, 2 and 3. Canvas fallback exercised. Software WebGL2 context loss and restoration exercised separately. |

The repair test models 4, 8 and 15 spawn seats plus projected perimeter and interior samples in every room. It sums planned walking times, full 2 s departure cooldowns, transit, a 250 ms allowance per command and 4 s of solo repair. The slowest samples took 14.790 s from Security on Core and 33.218 s from MedBay on Ring against a 45 s deadline. These are deterministic estimates. Human reaction time, detours and interrupted repairs can consume the margin.

### Runtime size

The [budget check](../../asset_budget_test.js) counts assembled HTML, CSS, local images, fonts, scripts, Vite chunks and Socket.IO once. Embedded data counts with its parent. The initial bound charges every legacy asset but excludes lazy chunks. Compression is calculated per file at gzip level 6. Actual network transfer depends on cache and server configuration.

| Quantity | Bytes |
| --- | ---: |
| Original runtime, raw | 1,314,760 |
| Initial conservative bound | 1,348,596 |
| Lazy chunks | 465,635 |
| Full runtime, raw | 1,814,231 |
| Full runtime, gzip estimate | 750,465 |
| One 792 × 492 RGBA8 deck surface | 1,558,656 |

GPU allocation was unavailable. The surface calculation excludes driver storage, framebuffers and other textures. The gallery is about 4 MiB. The development install uses about 154 MiB and the production dependency install about 11 MiB. These directories and Git history are outside the player download.

### Motion profiles

[crew_profile.js](../../crew_profile.js) drives one Chromium page at 1366 × 768 with the other seats moving via Socket.IO. Each sample follows entry and a warm-up, then alternates horizontal input for about 30 s in Lab. Each cell is the median of three runs. Values show **reference → working build**. Both used the lightweight rendering path. The profile predates the final review and rematch UI. Shared CPU load varied.

| Map | Crew | Median ms | p95 ms | p99 ms | Frames over 50 ms | DOM elements | Socket payload kB | JS heap MB after GC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Core | 4 | 33.3 → 33.3 | 66.6 → 66.7 | 133.2 → 116.7 | 56 → 78 | 2995 → 3284 | 354 → 357 | 3.79 → 3.90 |
| Core | 8 | 33.3 → 33.3 | 50 → 66.7 | 100 → 133.3 | 40 → 74 | 3321 → 3671 | 647 → 643 | 3.79 → 3.95 |
| Core | 15 | 33.3 → 33.3 | 83.3 → 50.1 | 150 → 100 | 83 → 62 | 3883 → 4230 | 1153 → 1180 | 3.83 → 3.94 |
| Ring | 4 | 33.4 → 33.3 | 83.3 → 66.7 | 116.6 → 133.3 | 118 → 97 | 2905 → 3216 | 356 → 354 | 3.78 → 3.97 |
| Ring | 8 | 33.3 → 33.3 | 66.6 → 50 | 116.6 → 100 | 70 → 49 | 3197 → 3556 | 659 → 649 | 3.79 → 3.93 |
| Ring | 15 | 33.3 → 33.3 | 66.7 → 66.7 | 116.6 → 133.3 | 71 → 70 | 3766 → 4118 | 1165 → 1158 | 3.83 → 3.97 |

Ring at 15 and Core at 8 need follow-up on slow frames. No 60 fps claim follows from these runs. This sample covers movement in Lab only. Separate repeated quiet, crisis and open-panel profiles, hardware GPU tests and end-to-end input latency remain outstanding.

## Coverage limits

The browser sessions use virtual displays. Physical phones, browser zoom from 80% to 200%, real assistive technology, WebKit and variable network RTT still need validation. Automated text samples cannot establish WCAG conformance. The drill simplifies reporting and voting. The client still resolves individual puzzle inputs. Server task ownership and final credit checks do not prove every intermediate puzzle step. Concurrent actions, crash recovery and old save migration have partial coverage. The rendering and typed network migrations are also partial.
