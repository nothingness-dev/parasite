# Inside the station

The previous view fitted a whole room inside the tactical display. Small actors competed with permanent launchers, and the wall panels continued behind each door. The new camera follows the player while the HUD stays in screen coordinates. Tap the room name or use Tab on the deck to see the tactical display.

## Before and after

| Surface | Previous | Current |
| --- | --- | --- |
| Lab | ![Lab in the map](../orbital/station_core-Lab.webp) | ![Lab at walking scale](station_core-Lab.webp) |
| Portrait | ![Previous phone view](../orbital/room-mobile.webp) | ![Portrait relay](room-mobile.webp) |

### Pressure doors

![Original storage and communications doors](door-before.webp)

| Locked | Passing |
| --- | --- |
| ![Locked storage door](door-detail.webp) | ![Storage door with shutters retracted](open-detail.webp) |

The painter ends the wall, cables and trim at each jamb. The same coordinates place the sliding leaves, sign and physical threshold. The two leaves retract inside clipped SVG tracks. Lock status comes from the game state. A player near a gate can trigger the visual opening, but transfers still require an accepted travel request.

| Orientation | Closed | Open | Locked |
| --- | --- | --- | --- |
| Top | [Gate Top Closed](gate-top-closed.webp) | [Gate Top Open](gate-top-open.webp) | [Gate Top Locked](gate-top-locked.webp) |
| Right | [Gate Right Closed](gate-right-closed.webp) | [Gate Right Open](gate-right-open.webp) | [Gate Right Locked](gate-right-locked.webp) |
| Bottom | [Gate Bottom Closed](gate-bottom-closed.webp) | [Gate Bottom Open](gate-bottom-open.webp) | [Gate Bottom Locked](gate-bottom-locked.webp) |
| Left | [Gate Left Closed](gate-left-closed.webp) | [Gate Left Open](gate-left-open.webp) | [Gate Left Locked](gate-left-locked.webp) |

[Travel between rooms](passage.webp) · [Arrival at the reactor](arrival.webp)

The tunnel illustrates the existing timed transfer. It is not a separate playable room. A reconnect uses the authoritative route and arrival state.

## Six departments

| Deck | Station Core | Outpost Ring |
| --- | --- | --- |
| **Lab** — Specimen tank and sample racks | ![Lab](station_core-Lab.webp) | ![Lab](outpost_ring-Lab.webp) |
| **Reactor** — Core, power banks and coolant feeds | ![Reactor](station_core-Reactor.webp) | ![Reactor](outpost_ring-Reactor.webp) |
| **Security** — Camera wall and server racks | ![Security](station_core-Security.webp) | ![Security](outpost_ring-Security.webp) |
| **Storage** — Strapped freight and marked bays | ![Storage](station_core-Storage.webp) | ![Storage](outpost_ring-Storage.webp) |
| **MedBay** — Beds, monitors and triage station | ![MedBay](station_core-MedBay.webp) | ![MedBay](outpost_ring-MedBay.webp) |
| **Communications** — Dish, receivers and patch panels | ![Communications](station_core-Communications.webp) | ![Communications](outpost_ring-Communications.webp) |

## Movement and controls

![Suit facing up, down, left and right](directions.webp)

The camera clamps against the outer structure. Static tiles, service lines, shadows and wall lights are painted on entry. Raised housings fade when the local player passes behind them. Crew depth follows foot position. SVG and HTML controls preserve focus targets as the Canvas moves. The local client predicts steering, and the server samples the last accepted motion, normalizes direction and sweeps a maximum of 64.8 units per command. A zero direction stops movement. Each segment expires within 180 ms.

### Deck and map

[Actions](actions.webp) · [Controls](controls.webp) · [Expanded](expanded.webp) · [Mission](mission.webp) · [Pinned](pinned.webp) · [Gameplay Desktop](gameplay-desktop.webp) · [Gameplay Mobile](gameplay-mobile.webp)

### Responsive views

[Touch](touch.webp) · [Rotated](rotated.webp) · [Display 390](display-390.webp) · [Display 640](display-640.webp) · [Display 768](display-768.webp) · [Display 3440](display-3440.webp)

### Touch panels

[Touch Chat](touch-chat.webp) · [Touch Crew](touch-crew.webp) · [Touch Evidence](touch-evidence.webp) · [Touch Mission](touch-mission.webp)

### Boarding

[Entry Desktop](entry-desktop.webp) · [Settings](settings.webp) · [Suit Locker](suit-locker.webp) · [Create Room](create-room.webp) · [Join](join.webp) · [Lobby](lobby.webp) · [Boarding](boarding.webp) · [Role Reveal](role-reveal.webp)

### Communication

[Communications](communications.webp) · [Crew Sidebar](crew-sidebar.webp) · [Evidence Drawer](evidence-drawer.webp) · [Tasks Sidebar](tasks-sidebar.webp)

### Emergencies

[Sabotage Selector](sabotage-selector.webp) · [Emergency Lights](emergency-lights.webp) · [Emergency Doors](emergency-doors.webp) · [Emergency Reactor](emergency-reactor.webp) · [Emergency Comms](emergency-comms.webp) · [Repair](repair.webp)

### Voting and outcomes

[Meeting](meeting.webp) · [Voting](voting.webp) · [Vote Result](vote-result.webp) · [Ghost Mobile](ghost-mobile.webp) · [Gameover](gameover.webp) · [Breach Mobile](breach-mobile.webp)

### Instruments

[Instrument Wires](instrument-wires.webp) · [Instrument Memory](instrument-memory.webp) · [Instrument Code](instrument-code.webp) · [Instrument Reboot](instrument-reboot.webp) · [Instrument Stabilize](instrument-stabilize.webp) · [Instrument Calibrate](instrument-calibrate.webp) · [Instrument Scan](instrument-scan.webp) · [Instrument Encrypt](instrument-encrypt.webp) · [Instrument Cleanse](instrument-cleanse.webp) · [Instrument Restore](instrument-restore.webp)

### Quality presets

[Quality Low](quality-Low.webp) · [Quality Medium](quality-Medium.webp) · [Quality High](quality-High.webp) · [Quality Ultra](quality-Ultra.webp) · [Quality Auto](quality-Auto.webp)

## Verification notes

These captures combine local multiplayer sessions with controlled scenes for reproducible actor poses, doors, emergency effects, quality settings and instrument states. The human victory comes from a live local round. The parasite ending is a fixture. The mobile browser tests use Chromium touch emulation. The images here are compressed review copies, separate from runtime assets.

The display test covers 18 viewport sizes from 320 × 568 to 3440 × 1440. It checks full viewport coverage, the local avatar and the Actions control. Layout checks do not establish device performance, native software keyboard behavior or display cutout handling.

| Local Chromium sample | Previous menu | Current menu |
| --- | ---: | ---: |
| Initial encoded resource bodies in bytes | 1,119,976 | 1,156,019 |
| Retained JS heap after ten menu cycles in bytes | 1,854,032 | 1,875,508 |
| DOM nodes after ten cycles | 1,074 | 1,163 |
| Active interval timers after ten cycles | 2 | 2 |

| Players | Time sampled | Frame median / p95 | WebSocket payload both ways | JS heap before / after GC samples |
| --- | ---: | ---: | ---: | ---: |
| 4 | 4.316 s | 16.7 / 33.4 ms | 19,529 bytes | 3,402,048 / 3,544,236 bytes |
| 15 | 4.308 s | 16.7 / 33.4 ms | 19,553 bytes | 3,466,332 / 3,593,572 bytes |

One Chromium client at 1366 × 768 issued four movement bursts. Other local clients were stationary sockets. Both samples had 40 sent and 40 received frames. Heap measurements follow forced collection at either end of the sample. This short run does not measure total process memory or simultaneous movement under internet latency.

The rendered page, public resources and Socket.IO client total 1,280,390 bytes. Per-file gzip at level 6 estimates 589,313 bytes. Actual initial transfer depends on server compression and cache state. Run `node asset_budget_test.js` to reproduce the asset totals. See the [test commands](../../README.md) for the automated checks.
