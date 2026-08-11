# Manual Browser QA Checklist

Server: `http://localhost:3000`. Automated static and multiplayer coverage is available through the scripts in `package.json`; use this checklist for visual and interaction checks that still need a real browser.

## 1. Lobby and room settings

- [ ] Lobby renders the station theme with no broken SVG icons or blank tiles
- [ ] Parasites defaults to **Auto (based on players)** and shows the hint text
- [ ] Auto assigns exactly 1 parasite for 4 players and 2-3 for 6+ players
- [ ] Selecting 2 parasites explicitly assigns exactly 2 parasites
- [ ] Map selection offers only Station Core and Outpost Ring
- [ ] Kill cooldown, meeting duration, voting duration, and tasks per human apply to a new room
- [ ] Anonymous voting and role variant toggles affect the next game
- [ ] Volume control updates the mute icon, slider, and persisted audio setting
- [ ] Volume supports pointer input plus Arrow, Page, Home, and End keys; controls announce their active state
- [ ] Reduced audio follows system reduced motion by default, can be toggled explicitly, and stops continuous reactor audio

## 2. Gameplay

- [ ] Movement obeys map adjacency and locked doors
- [ ] Wires, memory, code, scan, hold, and sabotage minigames fit their dialogs
- [ ] Scan and hold tasks support pointer, touch, and keyboard holds without double progress or lingering drain timers
- [ ] Task dialogs focus the first control, trap Tab, close from Escape/backdrop, and return focus to the task
- [ ] Task completion uses the SVG check icon without a missing-glyph box
- [ ] Lights, Reactor, Doors, and Comms show the correct overlay and repair feedback
- [ ] Parasite kill cooldown counts down and the alpha cooldown uses the configured modifier
- [ ] Venting appears only on Outpost Ring routes: Reactor to MedBay and Lab to Storage
- [ ] Context guidance reflects nearby tasks, bodies, targets, and active sabotage locations

## 3. Meetings and voting

- [ ] Body reports and emergency calls use the configured meeting duration
- [ ] Anonymous results hide voter names; standard results reveal them
- [ ] Skip vote works, a tie causes no ejection, and the announcement is correct
- [ ] A skip majority or a skip tied for first never ejects a player
- [ ] Vote cards lock after confirmation and show the selected player or Skip
- [ ] Voting progress and the return-to-station countdown update without stale timers
- [ ] Dead players can use ghost chat but cannot send messages to living players

## 4. Roles

- [ ] Medic, detective, engineer, and janitor controls appear only for the correct role
- [ ] Kill, Medic, Detective, and camera pickers have readable options and usable 48px touch targets
- [ ] Role pickers trap Tab, close from Escape/backdrop, and restore focus to the ability button
- [ ] Medic, Detective, and Janitor controls switch to **Used** after success and remain used after reconnect
- [ ] Cameras show their 15-second cooldown and restore the remaining cooldown after reconnect
- [ ] Security cameras work only from Security and respect their usage rules
- [ ] Sabotage controls receive focus when opened and return focus to the Sabotage button when closed

## 5. Reconnect and lifecycle

- [ ] Refreshing mid-game restores role, tasks, room, map, cooldown, and active phase
- [ ] Host disconnect behavior is clear and leaves the room playable
- [ ] Game over appears after task completion, parasite victory, or elimination victory

## 6. Evidence and truth timeline

- [ ] A kill is absent from remote living players' Clue Feeds until evidence is discovered or reported
- [ ] Players in a vent destination receive an identity-free disturbance clue; players elsewhere receive nothing
- [ ] Body evidence shows its remaining lifetime and disappears from the map/action bar when it decays
- [ ] Camera and Detective findings appear only in the acting player's Clue Feed
- [ ] Janitor cleanup and Medic saves do not reveal hidden identities to the crew
- [ ] Public reports, meetings, sabotage, and voting results appear in every player's Clue Feed
- [ ] The post-game Truth Timeline is chronological and reveals exact killers, victims, vents, saves, and cleanup

## 7. Mobile layout

- [ ] HUD, map, chat, and action bar fit 375px without horizontal overflow
- [ ] Tasks and Players HUD buttons open the bottom drawer
- [ ] Drawer backdrop, close button, and Escape dismiss the drawer
- [ ] Drawer tabs and `aria-expanded` remain synchronized after Chat opens or the viewport resizes
- [ ] All gameplay controls have usable touch targets and no hover-only requirement
