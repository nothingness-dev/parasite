# PARASITE · Orbital field guide

These Chromium captures show the game at desktop and phone sizes. Select a frame to inspect it. The documentation images live outside the game server's static directory.

## Before and after

| Screen | Previous | Orbital |
| --- | --- | --- |
| Entry | ![Previous entry](before-entry-desktop.webp) | ![Orbital entry](entry-desktop.webp) |
| Lobby | ![Previous lobby](before-lobby.webp) | ![Berths](lobby.webp) |
| Outpost Ring | ![Previous chart](before-gameplay-desktop.webp) | ![Updated chart](gameplay-desktop.webp) |
| Patch panel | ![Previous instrument](before-instrument-wires.webp) | ![Patch instrument](instrument-wires.webp) |

## Room interiors

The room fixtures use the real geometry and two sample crew members. Every equipment footprint is derived from the same room layout used for movement. The four-player round above was captured against the local server.

| Sector | Station Core | Outpost Ring |
| --- | --- | --- |
| Lab | ![Sample chamber](station_core-Lab.webp) | ![Ring lab](outpost_ring-Lab.webp) |
| Reactor | ![Coolant runs and core](station_core-Reactor.webp) | ![Ring reactor](outpost_ring-Reactor.webp) |
| Security | ![Monitor bank](station_core-Security.webp) | ![Ring security](outpost_ring-Security.webp) |
| Storage | ![Strapped cargo](station_core-Storage.webp) | ![Ring storage](outpost_ring-Storage.webp) |
| MedBay | ![Triage beds](station_core-MedBay.webp) | ![Ring clinic](outpost_ring-MedBay.webp) |
| Communications | ![Relay array](station_core-Communications.webp) | ![Ring comms](outpost_ring-Communications.webp) |

## Crew and systems

| Boarding | In flight | Resolution |
| --- | --- | --- |
| [Suit locker](suit-locker.webp) | [Station Core](station-core.webp) | [Discussion](meeting.webp) |
| [Room setup](create-room.webp) | [Crew](crew-sidebar.webp) | [Ballot](voting.webp) |
| [Join](join.webp) | [Tasks](tasks-sidebar.webp) | [Verdict](vote-result.webp) |
| [Mission briefing](how.webp) | [Evidence](evidence-drawer.webp) | [Rescue and timeline](gameover.webp) |
| [Custom suits](boarding.webp) | [Radio](communications.webp) | [Breach fixture](breach-mobile.webp) |
| [Role](role-reveal.webp) | [Emergency](reactor-emergency.webp) | [Ghost](ghost-mobile.webp) |
| [Preferences](settings.webp) | [Sabotage controls](sabotage-selector.webp) | [Mission menu](pause.webp) |

## Mobile

| Entry | Map | Interior | Spectator |
| --- | --- | --- | --- |
| ![Entry](entry-mobile.webp) | ![Ring](gameplay-mobile.webp) | ![Comms](room-mobile.webp) | ![Observer](ghost-mobile.webp) |

## Instruments

Recorded after exercising their controls. Some frames show a completed operation.

| Electrical and logic | Control and biology |
| --- | --- |
| [Wires](instrument-wires.webp) | [Stabilize](instrument-stabilize.webp) |
| [Memory](instrument-memory.webp) | [Calibrate](instrument-calibrate.webp) |
| [Security code](instrument-code.webp) | [Scan](instrument-scan.webp) |
| [Encrypt](instrument-encrypt.webp) | [Cleanse](instrument-cleanse.webp) |
| [Restore](instrument-restore.webp) | [Reboot](instrument-reboot.webp) |

## Quality comparison

| Low | Medium | High | Ultra |
| --- | --- | --- | --- |
| ![Static](quality-Low.webp) | ![32 particles](quality-Medium.webp) | ![84 particles](quality-High.webp) | ![164 particles](quality-Ultra.webp) |

[Auto](quality-Auto.webp) selects Medium or High and samples 72 animation callbacks once during startup. Manual selection takes precedence. A still frame only shows part of the difference. The particle layer is painted once per density change and composited using a CSS transform. The browser removes this layer on hidden pages and in reduced motion.

## Verification notes

One local, headless Chromium run per revision at 1366 × 768 with GPU acceleration disabled. The reference was 4c87e2e. Initial body sizes include the Socket.IO handshake and exclude transport headers. The runtime inventory counts assembled HTML once, all assets under public, and the uncompressed Socket.IO client. Gzip numbers estimate individual files at level six.

| Measurement | Previous | Orbital |
| --- | ---: | ---: |
| Initial encoded body bytes | 783,776 | 1,119,976 |
| Startup script execution through connection + 850 ms | 33.9 ms | 24.8 ms |
| Median / p95 menu frame interval over 3 s | 16.7 / 16.7 ms | 16.7 / 16.7 ms |
| Main thread task time over 3 idle seconds | 80.8 ms | 129.9 ms |
| JS heap after GC, start → ten menu round trips | 1.69 → 1.77 MB | 1.77 → 1.85 MB |
| DOM elements, start → end | 978 → 978 | 1,074 → 1,074 |
| Tracked intervals, start → end | 2 → 2 | 2 → 2 |
| Incoming WebSocket frames during the short menu test | 1 | 1 |

The ten cycles opened Join and returned to the menu. These are short observations with variable host load. They cannot establish gameplay throughput, device battery drain, long-session memory stability or a target frame rate on phones. The replay control steps through recorded events only. Body positions and missing actions are never reconstructed.

Run `node asset_budget_test.js` for an up-to-date breakdown. This revision measured 1,244,347 raw bytes and 576,429 estimated compressed bytes. The 10 MB ceiling is decimal.
