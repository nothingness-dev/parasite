# PARASITE · Station field guide

[Controls and rules](../../README.md)

All captures use local test identities. Contact sheets group browser screenshots with aspect-preserving downscaling. The game never requests this directory.

![Reactor on the perimeter station](after.webp)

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
