# Interface and stability review

Base revision `46bfd1804bf7cc22de0c9d71608821736e1303bd`. This is a partial implementation of the third package. Rows 1–8 group existing features for regression review. The original first two specifications were unavailable, so those rows do not certify every earlier requirement.

| Phase | Feature | Main implementation | Check | Gallery evidence | Status and limits |
| --- | --- | --- | --- | --- | --- |
| 1 | Briefing | client/roles | tests/roles.cjs | [Roles](station-gallery/roles.webp) | Seven roles, 14 sizes, four DPR values in browser fixtures |
| 2 | Suits | public/js/suits.js | tests/assembly.cjs | [Suits](station-gallery/suits.webp) | Hall rendering verified, no physical touch run |
| 3 | Room art | public/js/habitat.js | test:spatial | [Lab](station-gallery/outpost_ring-Lab.webp) | Geometry covered, earlier captures retained |
| 4 | Motion | public/js/pilot.js | tests/latency.cjs | [Deck](station-gallery/deck-evidence.webp) | Synthetic callback delays, no hardware timing claim |
| 5 | Tasks | server/engine.js | test:tasks and test:ui | [Tools](station-gallery/fieldwork.webp) | Includes cancellation and duplicate starts |
| 6 | Witnesses | server/Visibility.js | test:witness | [Witness](station-gallery/witness.webp) | Both maps, selected private observations |
| 7 | Meetings | client/incident | test:ui | [Hearing](station-gallery/hearing-log.webp) | Live vote and ejection, no screen reader |
| 8 | Review | client/incident | test:ui | [Review](station-gallery/final-signals.webp) | Rematch and timeline, no full replay audit |
| 9 | Evidence and radio | public/js/expedition.js, client/ui | tests/evidence-live.cjs, tests/assembly.cjs | [Sheet](station-gallery/mobile-evidence.webp) | Room filter uses explicit metadata only. Unified panel control and radial selection remain incomplete |
| 10 | Lobby and practice | server/core/Assembly.js, client/ui/training.ts | tests/assembly-layout.cjs, tests/assembly.cjs | [Hall](station-gallery/assembly.webp) | Live four-player grid, 8/15 layout unit tests only. No walk-up scenery. Practice uses prompts for role and vent rules |
| 11 | Inputs | client/access | test:access, tests/assembly.cjs | [Draft](station-gallery/radio-draft.webp) | Simulated Y command and native keyboard. Lobby masking and hidden briefing cover only those surfaces |
| 12 | Multiplayer | server/core/ChatReceipts.js | test:chat, test:handover, test:persistence | [Radio](station-gallery/radio-draft.webp) | Retry history is bounded and in memory. Restart does not preserve receipts |

## Reproduce

Use Node 22.12 or later and run `npm ci`, `npm run build`, then `npm test` with an isolated data directory. Use a separate temporary directory for each server. Install the Playwright Chromium runtime before browser tests. In a separate shell, run the following against the locally built server. Run timing by itself.

```sh
export TEST_SERVER_URL=http://127.0.0.1:3000
node tests/assembly-layout.cjs
node tests/assembly.cjs
node tests/evidence-live.cjs
node tests/deck-timing.cjs
node tests/cycles.cjs
node tests/latency.cjs
node tests/roles.cjs
node tests/briefing-live.cjs
npm run test:deck
npm run test:access
npm run test:ui
npm run test:witness
npm run test:spatial
npm run test:reconnect
npm run test:handover
npm run test:budget
npm run test:full-flow
```

The full-flow script ended with its disconnect fallback. The UI test independently completed a live ejection, victory, timeline and rematch. The original handover test also timed out on the base version. Its two remote map clicks now use Enter according to the existing walk policy. The assertions on active travel, handover, reconnect and arrival are unchanged. The UI test now checks each added filter and panel size control in keyboard order.

## Ownership and privacy

| Request | Server guard and change | Delivery |
| --- | --- | --- |
| assembly_view | Current socket member in lobby, no gameplay mutation | Public square coordinates to requester |
| assembly_step | Lobby member, one free orthogonal square, minimum 100 ms between attempts | IDs and squares in this lobby only |
| assembly_suit | Lobby member, validated suit recipe | Public roster in this lobby |
| chat_message | Existing phase, connection, life and communications checks. Remember last 128 accepted nonempty IDs per sender and channel per round | Crew gets one delivery. Retry receives only an acknowledgement |
| dead_chat_message | Existing ghost membership checks and separate receipt history | Ghosts only. Retry gets an acknowledgement |
| Notes, filters, drafts, role practice | Browser only | No message sent until explicit radio submission |

A live retry used to produce two copies. The regression test now requires one copy and acknowledgement of the retry. No change was made to combat, victory, role odds or task rewards. This review does not certify every possible race, cross-round replay, keyboard-only round, multi-worker failure or late membership response.

## Measurements

One four-browser round per build, sampled before, during and after opening Evidence with a stationary player. All four final comparisons were exactly equal, including the first fixed object, world bounds and descendant canvas sizes. Center is the viewport midpoint transformed into local world coordinates. Origins differ across spawns.

| View | Fixed object x, y | Center x, y | Scale | Canvas pixels |
| --- | --- | --- | --- | --- |
| Desktop map 1366 × 768 | 157.44, 160.30 | 659, 290 | 1 | 714 × 290 |
| Desktop room | −870.70, 323.78 | 882.22, 316.81 | 1.72973 | 888 × 540 twice and 920 × 460 |
| Phone map 390 × 844 | 46.36, 287.78 | 167, 208.55 | 1 | 407 × 494 |
| Phone room | −841.48, 381.38 | 882.26, 317.20 | 1.15385 | 888 × 540 twice and 920 × 460 |

| Metric | Base | Candidate |
| --- | ---: | ---: |
| Initial upper bound, bytes | 1745747 | 1759334 |
| Runtime bytes | 2211472 | 2225059 |
| Per-file gzip total, bytes | 1011131 | 1015653 |
| Landing transfer including headers, bytes | 1436418 | 1450005 |
| Landing requests | 37 | 37 |
| Heap after warm-up plus 30 panel cycles, bytes | 4763696 | 4786848 |
| Listeners, warm and final | 370 | 401 |
| Canvases / contexts / intervals, warm and final | 5 / 1 / 2 | 5 / 1 / 2 |
| Frame interval median / p95, ms | 16.7 / 16.8 | 16.7 / 16.8 |

A single 15-second WASD loop on headless Chromium at 1366 × 768 with reduced motion and three socket peers produced 906 and 909 intervals. These are animation callbacks. Actual screen presentation, stable 60 fps, GPU performance, long-session memory and hardware controller support remain unverified. Panel cycles are not complete room join/exit cycles.
