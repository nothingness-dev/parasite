# Manual Browser QA Checklist

Server: `http://localhost:3000` (4 workers running). Open in Chrome/Edge desktop + mobile emulation (DevTools > device toolbar, iPhone 14 / Pixel 7). No browser automation exists, so these are eyeball checks.

## 1. Lobby & room settings
- [ ] Lobby renders the station theme, no broken SVG icons, no blank tiles
- [ ] "Parasites" select defaults to **Auto (based on players)** and shows the hint text
- [ ] "Auto" plays a 4-player game with exactly 1 parasite; 6+ players with 2-3 (see Constants.PARASITE_COUNT)
- [ ] Picking "2 parasites" explicitly yields exactly 2 parasites
- [ ] Map select offers only "Station Core" and "Outpost Ring" (no dead options)
- [ ] Kill cooldown / meeting / voting duration, tasks per human sliders reflect in a new room (createRoom sends them)
- [ ] Toggling "Anonymous voting" and "Role variants" off: named votes show names, no alpha/medic/detective/engineer variants appear
- [ ] Volume control: mute icon flips, slider works, no leftover `vol-zero` class in DevTools inspector on `#audio-controls`

## 2. Gameplay (station_core)
- [ ] Move between rooms; adjacency map enforces connections
- [ ] Task popups render minigames (wires, memory, code, sabotage-stab, scan, hold) without layout breakage
- [ ] Task complete shows the `✓` glyph on the badge, task list, and toast — must NOT render as tofu/box
- [ ] Sabotage (Lights / Reactor / Doors / Comms) triggers full-screen overlays; fix progress bar fills green and clears on fix
- [ ] Parasite kill button shows cooldown countdown; alpha variant cooldown is half the configured value
- [ ] Venting on outpost_ring only: Reactor↔MedBay, Lab↔Storage; on station_core the Vent button must not appear

## 3. Meetings & voting
- [ ] Body report and emergency button start meetings with configured duration
- [ ] Anonymous voting: results show "hidden"; non-anonymous: vote tallies visible
- [ ] Skip-vote works; tie → no ejection; ejection announcement correct
- [ ] Ghost chat: dead players see ghost banner and can chat only with dead players

## 4. Roles
- [ ] Medic protect, detective inspect, engineer repair pickers (camera/inspect/protect) open centered with dark backdrop and close on selection/cancel
- [ ] Security camera monitor works in Security room only

## 5. Reconnect & lifecycle
- [ ] Refresh mid-game: reconnect overlay appears, state restored (role, tasks, room, map)
- [ ] Host disconnect migrates host to another player (or shows clear error, whichever is intended)
- [ ] Game end screen appears after all tasks / parasite win / player elimination

## 6. Mobile layout
- [ ] HUD, task list, chat, and action bar fit 375px width without overflow
- [ ] Touch targets usable (no hover-only interactions); no horizontal scroll on game screens
