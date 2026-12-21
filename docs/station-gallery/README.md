# PARASITE · Station field guide

[Controls and rules](../../README.md)

All captures use local test identities. Contact sheets group browser screenshots with aspect-preserving downscaling. The game never requests this directory.

![Reactor on the perimeter station](after.webp)

## Death, quarantine and judgement

![A twin-fin pilot at the same zoom before falling, during impact, at rest, selected and scanned](suit-loss.webp)

The Lab sequence uses the same public recipe, 5341, through the scan. The final Clean frame is a separate six-player round. No operator role is drawn on the casualty. In the earlier renderer a tilted curved silhouette replaced the helmet and pack. Now each pose uses its own contact points on a 72 × 48 grid. The first four crops and the scanner are enlarged four times with nearest-neighbor sampling.

| What to inspect | Rendering path | Captures |
| --- | --- | --- |
| Twin fins, visor fracture, relay antenna, glove and selected outline | `room-interior.js` → `incident/suit.ts` | [Lab sequence and recovery](lab-log.webp) |
| Six poses and six private interruptions | `incident/art.ts` and `incident/suit.ts` | [Midpoint fixtures](incident-poses.webp) |
| Suit failure, observer controls, room locator and scan | `incident/index.ts` | [Live sequence](hearing-log.webp) |
| Evidence, discussion chamber and ballot | `console.ts`, `chamber.ts`, `renderMeetingPreview` and `renderVoteGrid` | [Discussion and vote](hearing-log.webp) |
| Sealing the hatch, a team ending and the recorded sector | `orbit.js`, `incident/panels.ts` and `incident/replay.ts` | [Verdict and review](hearing-log.webp) |
| Task power, last infection eliminated, rescue, meltdown and takeover | `incident/panels.ts` and `incident/debrief.css` | [Five station states](final-signals.webp) |

### Discussion, manifest and playback

![Compact hearing, final crew cards and highlighted event on Station Core](round-panels.webp)

The hearing uses the live clock, caller and scan. The composer stays below the log and the crew list scrolls independently. At the end of a round, select **Review events** or select a record directly. Filter by participant and event type, step, play or scrub. The log shows the recorded location only when the event has one. Closing playback, leaving a round or hiding the page stops the timer.

| Area | Design target | First browser capture | Change and verification |
| --- | --- | --- | --- |
| Discussion | Narrow incident strip with its own clock | At 1120 × 672 the banner took 271 px. The first revision let the projector cover the clock. | Bound the canvas to its grid cell. The banner now takes 101 px at that size and 67 px at 794 × 467. |
| Empty channel | Radio centered above a bottom composer | An unread-message button broke the adjacent-sibling selector. The composer jumped to the top. | Match the empty log across siblings. Check composer clearance and a 44 px minimum send target. |
| Crew cards | Inset, aligned statistics below the suit | The final roster had a single wrapped line of counters against the edge. | Separate labels and values, wrap names and require at least 8 px below the final row. |
| Map | A labeled station plan beside the selected record | The old plan occupied a 136 px high strip at 1120 × 672. | Render the six rooms at their recorded layout positions, with a bracket and label for the active room. Check both layouts and the absence of a marker on unlocated events. |
| Playback | One row of transport controls plus a scrubber | Speed filled an entire row. At 600 × 420 and 640 × 360 a stacked map pushed playback off screen. | Keep speed beside Next and switch short landscape windows to two columns. Test all controls at each size. |
| Single event | Visible breathing room below the map caption | Filtering a live round to a single kill put the caption against the rail. | Reserve space even for short lists. Require 10 px below the map label after a one-event redraw. |

### Rules and visibility

- Tap an unreported suit to approach. Select again to cycle a nearby stack. Tab and Enter work on the floor controls. The action names the target in range. The server checks the current position again when receiving the command.
- The server takes only the seat and four public suit digits from the victim. Scene clearance and a stable body ID select the pose. The `bodySuits` lookup is built from each viewer’s filtered bodies. An ordinary loss packet contains the kit alone. During a report, the scanner and restored meeting carry the same public scan. An emergency meeting has no scan.
- A Janitor sends `clean_body` with room, owner and body IDs. Only the first valid, in-range request for an unreported, unexpired body consumes the charge. Only that socket receives `body_cleaned` and the recovery art. Other clients get updated visibility. The floor scratch is temporary and local. Existing witness notes survive. Future equipment should use this same acknowledgement boundary.
- A ghost can switch between station view, sector monitoring and a follow target. The monitor is a schematic based on authorized room snapshots. A missing subject has no predicted position. History and ghost chat remain on the dead player's own client.
- The host can turn off **Reveal ejected team**. This hides the verdict and the team in the live announcement until the final roster. **Anonymous voting** separately suppresses the tally. Other clients never need individual ballots. A tie, no ballots and an explicit skip have separate results. Confirmation remains mandatory.
- **Review clues** searches personal observations. Selecting one only changes the draft. Crew messages sent during a hearing can be read in the final review as claims. Ghost chat, personal notes and unsubmitted drafts never enter that log.
- The last 250 records are ordered by sequence, with time measured from round start. Play, pause, step or scrub, then filter by event or actor. Long gaps are marked and compressed. Only confirmed sectors have markers. Walking between recorded points is never inferred. Survival ends on elimination, permanent departure or the end of the round. A save counts when a shield absorbs an attack. Missing stats on older saves stay absent.

### Reproduce locally

Install with `npm ci` and run `npm run build`. In one terminal start an isolated game server, then run the browser tests against its address from another terminal. Use a local Chromium installed for Playwright. The short expiry below is only for the ordering tests.

```sh
PORT=3160 PARASITE_DATA_DIR="$(mktemp -d)" node server.js
```

```sh
export TEST_SERVER_URL=http://127.0.0.1:3160
UI_SCREENSHOT_DIR=./data/panels node tests/panel-review.cjs
UI_SCREENSHOT_DIR=./data/incident node tests/incident.cjs
UI_SCREENSHOT_DIR=./data/preview node tests/incident-preview.cjs
node tests/witness.cjs
node tests/incident-races.cjs
```

Use `INCIDENT_FRAMES` with an empty output directory to capture the live browser sequence. Set `ONE_ROUND=1` or `CLEAN_ONLY=1` to record each branch separately. With normal evidence lifetime the decay test waits roughly one minute. To speed it up start a separate isolated server with `PARASITE_BODY_DECAY_MS=2000` for the race tests alone.

The preview is a Playwright script. It freezes illustrations at 0, 450 and 1200 ms, checks 14 viewport sizes and samples four device scales. Its 30-cycle check covers effect and review disposal. The live tests cover Lab, a Storage entrance, MedBay in darkness on both maps, private abilities, reconnect after death and during a meeting, sealed results, and rematch consent. A browser emulation does not verify physical touch devices or screen reader output.


## From the airlock to the hearing

[Both stations](atlas.webp) · [Unlabelled and monochrome views](cutaways.webp) · [Briefing, settings, reconnect and radio](briefing.webp)

The hub connects every pair of sectors on **Station Core**. Follow the rim on **Outpost Ring** or take the powered diagonal. The private overlay is shown only in a synthetic parasite view. Compare the upper two images in [the duct and alert sheet](witness.webp). A missing duct line on a crew screen is intentional.

[Lab with a full crew](crowd.webp) · [Discussion table and list](tribunal.webp) · [Cable rotation and live instruments](fieldwork.webp) · [End screen, failure recovery, movement and vent](finish.webp)

### Isolation Bay 04

[Scanner on the ring](isolation.webp) · [Portrait clearance](isolation-phone.webp)

A short request can finish before the bay appears. Longer waits show an operator behind quarantine glass. Look closely at the hand on the sensor. The reflection, passing shadow and seal filament are fictional and independent of the match. The pulse does not measure network progress. Returning to a live deck uses a compact connection prompt.

To capture the bay without slowing production or creating a room, start the built local server and run the following from the repository root with Playwright Chromium installed.

```sh
UI_SCREENSHOT_DIR=docs/screenshots/airlock node tests/airlock.cjs
```

The [airlock check](../../tests/airlock.cjs) drives the actual overlay with simulated requests, including a delayed response, a replaced request, 30 open/close cycles, keyboard focus and reduced motion across 14 screen sizes. The gallery uses synthetic previews. Browser animations can be paused or scrubbed with the browser animation inspector.

### Behind the visor

[All seven roles and sealed view](roles.webp) · [Phone](roles-phone.webp) · [Pixel badges](roles-badges.webp) · [Monochrome](roles-mono.webp)

The operator steps through the glass of Isolation Bay 04. Find the pulse in the Medic's visor, the interrupted trail on the Detective's reader and the scratch the Janitor leaves behind. The badge sheets run from Medic, Human, Engineer and Detective through Parasite, Alpha and Janitor. The 16 and 24 px rows use a dedicated miniature. The 32, 48 and 96 px rows use the full emblem.

Use **Hide role** or focus the button and press Space or Enter. Leaving the tab seals the glass. Use **Show role** to reopen it. The server still opens the deck on schedule. A late assignment skips the scan if less than two seconds remain. A sealed display removes the private text, portrait, tint and allies from the page. The shared hatch sound carries no team information. The guide describes possible roles and the scoreboard uses only information released after the round.

[Portraits](../../client/roles/portraits.ts), [suit](../../client/roles/suit.ts), [bay](../../client/roles/chamber.ts) and [insignia](../../client/roles/badges.ts) generate inline SVG in the shared bundle. [The controller](../../client/roles/index.ts) owns the view and [the rail](../../client/roles/clock.ts) measures remaining time. No role-specific network request is needed.

With a local server running via `npm start` and Playwright Chromium installed, use these commands in a second terminal at the repository root.

```sh
UI_SCREENSHOT_DIR=docs/screenshots/roles ROLE_FRAME_MS=600 node tests/roles.cjs
node tests/briefing-live.cjs
```

[The preview](../../tests/roles.cjs) freezes the clock and samples each role without a match. Set `ROLE_FRAME_MS` to select a point in the reveal. It also saves frames at 0, 600 and 1600 ms. [The live check](../../tests/briefing-live.cjs) creates isolated four- and five-player rounds, checks recipient-specific data, reconnects in the last second and transfers a session between tabs. Set `TEST_SERVER_URL` if the local server uses a different port.

The Chromium fixture covered 14 viewport sizes and sampled larger type at additional device pixel ratios. In one run, the listener count stayed at 348 after 30 cycles and the median frame interval was 16 ms. These measurements depend on the host and browser.


## Living station

![Six perimeter rooms followed by six core rooms](living-decks.webp)

Read left to right across each pair of rows. Communications, Lab and MedBay are above Reactor, Security and Storage. The upper pair shows Outpost Ring. The lower pair shows Station Core. These are wide local fixtures with four crew and a fallen suit. The original atlas below retains the approach and doorway views.

[Private repair network](repair-network.webp) · [Deck with a 15-player roster](occupied-deck.webp)

The equipment inserts use a fixed local grid and the existing station footprints. The same suit parts draw the locker, public actors and casualties. Facing changes the helmet independently of the tank. Boot phase uses distance in world units. Presets contain only the existing four-digit cosmetic recipe.

### Reproduce

After building, start an isolated local server. Point TEST_SERVER_URL at that server, set UI_SCREENSHOT_DIR to an empty directory and run the following with Playwright Chromium installed.

```sh
node tests/living-station.cjs
node tests/bench-live.cjs
node tests/cycles.cjs
```

The room fixture covers wide, close and portrait views, preset recall and cancel, interrupted repair, sabotage access and cleanup, zoom and a crowded room. The bench test uses live sessions and captures initial, interactive and accepted states. The cycle test warms up twice and compares two groups of 15 iterations. Run the separate spatial and operations suites to exercise server range checks, cooperative repair and delivery credit.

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
| [Memory, keypad, wires, reboot, tuning and mirrors](panels.webp) · [Scan, delivery, decontamination, encryption and stabilization](samples.webp) | Live local instruments with server-checked attempts. Each starts from its own generated order. |

The 15-person hearing, role-specific maps, crowd and notification burst use synthetic state in a real browser. The interrupted connection artwork uses the live loading component with a simulated reason. Stage names and route illustrations do not imply that a real outage occurred.

## Implementation notes

`room-paths.js` owns the footprints and the two navigation graphs are defined in `Constants.js`. A shared point and wall orientation determine the hatch anchor and arrival. `habitat.js` paints fixed detail once per room. `deck-art.js` fits rigid mechanisms uniformly and uses independent service panels to fill the shell. `pilot.js` clamps a single zoom to the scene and snaps the final translation to physical pixels. Local development on localhost or 127.0.0.1 supports `?geometry=1` to outline machine footprints.

## Crossings and witnesses

A Core link takes 3 s. Ring rim links take 3.4 s and the powered bridge takes 5.2 s. The bridge closes to new travel in a blackout. Lanes and turns use server time. Turning back before 70% retains the original deadline. There is no indefinite stop. Meeting transitions cancel travel. A lock blocks new departures while accepted transfers keep their deadlines. The pressure cabin protects its occupants from attacks, body interaction and work.

A living traveler can see the names and lanes of other living passengers within 24% of the same crossing, including those coming the other way. A blackout suppresses these contacts. On deck, the server restricts blackout visibility by distance and line of sight. A report reveals the public clue. The private truth record stays on the server until the verdict.

The review marks only sectors recorded by the engine. A camera event refers to the observed sector. Events without a location render text with no marker. No route is inferred between observations. After the round, the connected crew can agree to return to a fresh lobby. Votes are scoped to a connection and are deliberately volatile across a restart.

## Verification

The comparison starts at [the preceding release](https://github.com/nothingness-dev/parasite/tree/07097bb4c75fbb170779edc7a359d54f13ea75ac). All sessions, names, notes and saves are disposable. Run the server and checks as described in the [development guide](../../README.md).

| Area | Reproduction and observation |
| --- | --- |
| Landing and manual | [scroll.cjs](../../tests/scroll.cjs) moves the pointer to the edges and reads to the end of the manual. At 1920 × 840 the old header shifted by 4 px and the document moved 334 px. After isolating the sky, background scroll stayed at zero across five viewports in Chromium and Firefox. The largest measured pointer shift was 0 px in Chromium and 0.051 px or less in Firefox. |
| Overlay geometry | [panels.cjs](../../tests/panels.cjs) measures the map and deck at 1440 × 900 and 390 × 844. Six overlays, both sides, 20 cycles under reduced motion. The largest measured change was 0 CSS px. |
| Visibility | [console.cjs](../../tests/console.cjs) exercises both maps, private ducts, wheel zoom, drag, 20 alerts, a mixed-script transcript, a 15-player hearing and an unsent quote. [witness.cjs](../../tests/witness.cjs) covers two five-player rounds including blackout, a report, rejoin, verdict and a second round. |
| Direct interaction | [bench-live.cjs](../../tests/bench-live.cjs) solves ten instruments and the delivery step through controls. [orders.cjs](../../tests/orders.cjs) checks 256 seeds per kind, including wrong and stale submissions. Server validation covers the final solution and applicable time checks. It does not reconstruct every physical control gesture. |
| Steering | [latency.cjs](../../tests/latency.cjs) delays local walk callbacks by 0, 100 and 250 ms with jitter and duplicates. It verifies reversal, blur and agreement with the last stop. This simulates event delivery on a local socket. |
| Round UI | [ui_redesign_test.js](../../ui_redesign_test.js) passed 50 checks including a live four-client verdict and rematch. Its older puzzle fixtures intercept credit. The separate bench test verifies actual credit. |
| Resource lifetime | [cycles.cjs](../../tests/cycles.cjs) warms the browser for two passes and opens and closes six panels twenty more times. The final Chromium run held 358 listeners, four canvases, one audio context and two intervals. Heap after forced collection went from 2.72 to 2.83 MB in this sample. |

### Runtime size

| Budget in bytes | Reference | Current |
| --- | ---: | ---: |
| Initial upper bound | 1,447,543 | 1,467,841 |
| All runtime files | 1,913,178 | 1,933,476 |
| Gzip, level 6 per file | 783,590 | 792,542 |

[The budget check](../../asset_budget_test.js) counts embedded assets inside their parent files, lazy imports separately and the unminified Socket.IO client once. Before the airlock update, first navigation in local Chromium transferred 1,324,616 bytes over 37 completed requests, including headers. An earlier build used 1,235,366 bytes over 36 requests. Actual transfers vary with negotiation and caching. The lazy group accounts for 465,635 raw bytes. Synthesized audio ships in the script total. The browser decodes art and creates audio buffers at runtime. Documentation and development dependencies stay outside the runtime budget.

### Motion profiles

The [sampling script](../../crew_profile.js) uses one visible client at 1366 × 768 and socket peers in Lab. It reports frame intervals, counts above 50 ms, traffic, DOM and collected heap. The input metric ends at the next animation callback. A reactor display fixture exercises crisis rendering independently of live emergency logic. The software renderer on a shared machine is useful for comparisons but cannot certify physical frame rates.

## Coverage limits

Automated contrast and focus tests do not establish full accessibility compliance. Physical touch devices, real assistive technology, WebKit and variable network paths need separate validation. The loading artwork uses a shared scene. The training scenario simplifies some round events. There is still a mix of typed modules and legacy scripts.

## Interface review

These captures use four local test players. Spawn points vary between rounds. Use the measurements in the [review](../interface-review.md) for within-round comparisons.

| Original mobile drawer | Mobile sheet |
| --- | --- |
| ![Original drawer](before-evidence.webp) | ![Evidence sheet](mobile-evidence.webp) |

![Lab with the evidence timeline open](deck-evidence.webp)
![Departure hall](assembly.webp)
![Local notes](private-note.webp)
![Unsent radio draft](radio-draft.webp)
