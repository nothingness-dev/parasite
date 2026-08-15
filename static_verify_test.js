const fs = require("fs");
const path = require("path");

let failures = 0;
function check(label, cond, extra) {
  console.log((cond ? "  PASS" : "  FAIL") + " - " + label + (extra ? " " + JSON.stringify(extra) : ""));
  if (!cond) failures++;
}

const html = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8");
const js = fs.readFileSync(path.join(__dirname, "public", "js", "client.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "public", "css", "style.css"), "utf8");
const iconsJs = fs.readFileSync(path.join(__dirname, "public", "js", "icons.js"), "utf8");
const engineJs = fs.readFileSync(path.join(__dirname, "server", "engine.js"), "utf8");

const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const dynamicIds = new Set([
  ...[...js.matchAll(/\.id\s*=\s*'([^']+)'/g)].map((m) => m[1]),
  ...[...js.matchAll(/id="([^"]+)"/g)].map((m) => m[1]),
]);
const knownIds = new Set([...htmlIds, ...dynamicIds]);

console.log("=== 1. getElementById ids exist in index.html or are created dynamically ===");
const getById = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
const getById2 = [...js.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
const allById = [...new Set([...getById, ...getById2])];
const missingById = allById.filter((id) => !knownIds.has(id));
check("no missing getElementById targets", missingById.length === 0, missingById);

console.log("=== 2. querySelector(#id) targets exist in index.html or are created dynamically ===");
const qsIds = [...new Set([...js.matchAll(/querySelector\('#([^']+)'\)/g)].map((m) => m[1]))];
const pureIdQs = qsIds.filter((id) => /^[\w-]+$/.test(id));
const missingQs = pureIdQs.filter((id) => !knownIds.has(id));
check("no missing querySelector(#id) targets", missingQs.length === 0, { pure: pureIdQs, missing: missingQs });

console.log("=== 3. icon() names exist in icons.js ===");
const ICONS_RE = /const ICONS\s*=\s*\{([\s\S]*?)\n\};/;
const iconsMatch = iconsJs.match(ICONS_RE);
const iconKeys = new Set();
if (iconsMatch) {
  for (const m of iconsMatch[1].matchAll(/(\w+):\s*`/g)) iconKeys.add(m[1]);
}
const usedIcons = [...new Set([...js.matchAll(/icon\('([^']+)'/g)].map((m) => m[1]))];
const missingIcons = usedIcons.filter((k) => !iconKeys.has(k));
check("no missing icon() keys", missingIcons.length === 0, { used: usedIcons, missing: missingIcons });

console.log("=== 4. CSS classes used in client.js exist in style.css ===");
const INTENTIONAL_UNSTYLED = new Set([
  "visible", // JS state tracker for advanced panel animation
]);
const usedClasses = new Set();
for (const m of js.matchAll(/classList\.(?:add|remove|toggle)\('([^']+)'/g)) usedClasses.add(m[1]);
for (const m of js.matchAll(/className\s*=\s*'([^']+)'/g)) m[1].split(/\s+/).forEach((c) => c && usedClasses.add(c));
const cssClasses = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
const missingClasses = [...usedClasses].filter((c) => !cssClasses.has(c) && !INTENTIONAL_UNSTYLED.has(c));
check("no missing CSS classes", missingClasses.length === 0, missingClasses);

console.log("=== 5. socket.on events in client exist as server emits (all server files) ===");
const serverDir = path.join(__dirname, "server");
function collectServerEmits(dir) {
  const emits = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) emits.push(...collectServerEmits(full));
    else if (name.endsWith(".js")) {
      const src = fs.readFileSync(full, "utf8");
      emits.push(...[...src.matchAll(/\.emit\(['"]([^'"]+)['"]/g)].map((m) => m[1]));
    }
  }
  return emits;
}
const serverEmits = new Set(collectServerEmits(serverDir));
const clientOns = [...new Set([...js.matchAll(/socket\.on\('([^']+)'/g)].map((m) => m[1]))];
const missingEmits = clientOns.filter((e) => !serverEmits.has(e) && e !== "connect" && e !== "disconnect");
check("every client socket.on has a server emit", missingEmits.length === 0, missingEmits);

console.log("=== 6. socket.emit events in client exist as server handlers ===");
const serverDirOns = [];
(function collectServerOns(dir) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) collectServerOns(full);
    else if (name.endsWith(".js")) {
      const src = fs.readFileSync(full, "utf8");
      serverDirOns.push(...[...src.matchAll(/socket\.on\(['"]([^'"]+)['"]/g)].map((m) => m[1]));
    }
  }
})(serverDir);
const serverOns = new Set(serverDirOns);
const clientEmits = [...new Set([...js.matchAll(/socket\.emit\('([^']+)'/g)].map((m) => m[1]))];
const missingHandlers = clientEmits.filter((e) => !serverOns.has(e) && e !== "disconnect");
check("every client socket.emit has a server handler", missingHandlers.length === 0, missingHandlers);

console.log("=== 7. no stale emoji/ZWJ glyphs in UI files ===");
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE0F}]/gu;
const ALLOWED_GLYPHS = "\u2713"; // U+2713 CHECK MARK: universal BMP glyph, intentionally used
for (const f of ["public/index.html", "public/js/client.js", "public/css/style.css", "public/js/icons.js"]) {
  const c = fs.readFileSync(path.join(__dirname, f), "utf8");
  const bad = (c.match(EMOJI_RE) || []).filter((g) => !ALLOWED_GLYPHS.includes(g));
  check("no emoji in " + f, bad.length === 0, bad);
}

console.log("=== 8. mobile gameplay drawer is wired end-to-end ===");
check("mobile drawer backdrop exists", htmlIds.has("mobile-panel-backdrop"));
check("mobile drawer title exists", htmlIds.has("mobile-panel-title"));
check("drawer open styles exist", css.includes(".side-panel.open"));
check("drawer close handler is exposed", js.includes("window.closeGamePanel = closeGamePanel"));
check("HUD tabs expose expanded state", html.includes('aria-expanded="false"'));

console.log("=== 9. meeting and voting feedback is wired end-to-end ===");
check("voting progress exists", htmlIds.has("voting-progress"));
check("vote selection status exists", htmlIds.has("vote-selection-status"));
check("results return progress exists", htmlIds.has("results-return-fill"));
check("vote cards use native buttons", js.includes('<button type="button" class="vote-card'));
check("vote confirmation locks the UI", js.includes("socket.on('vote_confirmed'"));
check("icon renderer is not shadowed by DOM variables", !/const\s+icon\s*=\s*document\./.test(js));

console.log("=== 10. ability dialogs and hold controls are robust ===");
check("shared action picker is styled", css.includes(".action-picker-overlay") && css.includes(".action-picker-option"));
check("shared action picker exposes modal semantics", js.includes("overlay.setAttribute('aria-modal', 'true')"));
check("legacy inline role pickers are removed", !/(?:kill|camera|inspect|protect)-picker/.test(js));
check("action picker restores focus", js.includes("_actionPickerReturnFocus?.isConnected"));
check("hold controls use pointer cancellation", js.includes("'pointercancel'") && js.includes("'lostpointercapture'"));
check("hold controls do not mix touch and mouse starts", !js.includes("addEventListener('touchstart'") && !js.includes("addEventListener('mousedown'"));
check("minigame visibility is announced", html.includes('id="minigame-modal"') && html.includes('aria-hidden="true"'));
check("single-use role controls render consumed state", js.includes("G.medicUsed ? ' Used'") && js.includes("G.detectiveUsed ? ' Used'"));
check("reconnect restores authoritative ability state", js.includes("d.abilityUsed?.medic") && js.includes("d.cameraCooldownRemaining"));
check("camera cooldown is per player", fs.readFileSync(path.join(__dirname, "server", "engine.js"), "utf8").includes("cameraCooldowns[playerId]"));
check("expired reconnects clear stale screens and local session state", js.includes("function resetClientSession()") && js.includes("terminalReconnectFailure") && js.includes("showScreen('screen-landing')"));
check("reconnect restores meeting and voting context", js.includes("const meeting = d.meeting || {}") && js.includes("const voting = d.voting || {}") && engineJs.includes("votedCount: Object.keys(state.votes || {}).length"));

console.log("=== 11. task operation lifecycle is acknowledgement-driven ===");
check("task modal waits for server acknowledgement", js.includes("socket.on('task_started'") && js.includes("openMinigame(task, data)") && !js.includes("socket.emit('start_task', { roomId: G.roomId, playerId: G.playerId, taskId: task.id });\n  openMinigame(task);"));
check("duplicate task starts are rejected on the server", engineJs.includes('activeTaskHandles.has(taskKey)') && engineJs.includes('Task already in progress'));
check("task cancellation is routed end-to-end", js.includes("socket.emit('cancel_task'") && engineJs.includes('socket.on("cancel_task"') && engineJs.includes('interruptActiveTask(roomId, playerId, taskId, socket, "Task cancelled")'));
check("task cards expose operation state", js.includes("'Connecting'") && js.includes("active ? 'In progress'") && css.includes(".task-item.is-active"));
check("tasks only finish after minigame success", engineJs.includes('socket.on("submit_task_early"') && engineJs.includes("activeTaskHandles.set(taskKey, { startedAt: Date.now() })") && !engineJs.includes("const taskTimeoutId = setTimeout"));
check("phase, movement, and reconnect transitions interrupt active tasks", engineJs.includes('interruptRoomActiveTasks(roomId, "Meeting called")') && engineJs.includes('interruptPlayerActiveTasks(roomId, playerId, socket, "Movement interrupted the task")') && engineJs.includes('interruptPlayerActiveTasks(roomId, player.id, socket, "Connection interrupted")'));

console.log("=== 12. evidence privacy and truth timeline are wired end-to-end ===");
check("clue feed structure exists", htmlIds.has("clue-feed-list") && htmlIds.has("clue-feed-count"));
check("truth timeline structure exists", htmlIds.has("truth-timeline-list"));
check("clue feed and timeline are styled", css.includes(".clue-feed-item") && css.includes(".truth-timeline-item"));
check("client consumes scoped clue events", js.includes("socket.on('clue_event'") && !js.includes("socket.on('game_event'"));
check("truth timeline renders only at game over", js.includes("renderTruthTimeline(data.timeline)"));
check("client uses personalized visible bodies", js.includes("data.visibleBodies") && !js.includes("G.visibleBodies = (data.bodies"));
check("server never sends raw body state in bodies payload", !engineJs.includes("bodies: state.deadBodies"));
check("server redacts hidden body metadata before emitting", engineJs.includes("function serializeVisibleBody(body)") && engineJs.includes(".map(serializeVisibleBody)"));
const logEventBody = engineJs.match(/function logEvent\([^]*?\n\}/)?.[0] || "";
check("truth logger does not broadcast", logEventBody.length > 0 && !logEventBody.includes(".emit("));
check("janitor cleanup is private to the actor", engineJs.includes('socket.emit("body_cleaned"') && !engineJs.includes('io.to(roomId).emit("body_cleaned"'));
check("body decay timers are lifecycle-owned", engineJs.includes("scheduleBodyDecay(roomId, body)") && engineJs.includes("clearRoomBodyDecayTimers(roomId)"));
check("reported bodies cannot be reported twice", js.includes("x=>x.room===G.currentRoom&&!x.reported") && js.includes("b=>b.room===G.currentRoom&&!b.reported"));
check("reporting cancels the local evidence timer", js.includes("if (G.bodyDecayTimers[b.bodyId]) clearTimeout(G.bodyDecayTimers[b.bodyId])"));
check("authoritative reported bodies clear stale evidence timers", js.includes("visibleBodies.filter(body => body.reported)"));

console.log("=== 13. audio controls are accessible and resilient ===");
check("volume slider includes a spoken value", html.includes('id="volume-track"') && html.includes('aria-valuetext="Volume 60%"'));
check("volume slider supports standard keyboard controls", js.includes("e.key === 'ArrowRight'") && js.includes("e.key === 'PageUp'") && js.includes("e.key === 'Home'") && js.includes("e.key === 'End'"));
check("audio buttons expose their current state", js.includes("btn.setAttribute('aria-pressed', String(muted))") && js.includes("Reduced audio effects enabled"));
check("stored audio settings are normalized", fs.readFileSync(path.join(__dirname, "public", "js", "sound.js"), "utf8").includes("function normalizeSettings(saved)") && fs.readFileSync(path.join(__dirname, "public", "js", "sound.js"), "utf8").includes("function clampVolume(value"));

console.log("=== 14. keyboard focus and custom-select semantics are resilient ===");
check("viewport preserves browser zoom", html.includes('name="viewport" content="width=device-width, initial-scale=1.0"'));
check("custom select keeps DOM focus on its combobox", js.includes("function setActiveOption(idx) {") && js.includes("o.setAttribute('tabindex', '-1')") && js.includes("trigger.setAttribute('aria-activedescendant'"));
check("custom select handles navigation from its combobox", js.includes("if (open) setActiveOption(activeIndex + 1)") && js.includes("if (open) selectOption(options[activeIndex])"));
check("prevented control keys do not reach game shortcuts", js.includes("if (e.defaultPrevented) return;") && js.includes("ae.closest?.('.custom-select')"));
check("mobile drawer restores a visible focus target", js.includes('document.querySelector(`.hud-tab[data-panel="${selected}"]`)?.focus()') && js.includes("panel?.querySelector('.mobile-panel-header button')?.focus()"));

console.log("=== 15. gameplay shell keeps intelligence, navigation, and commands separate ===");
check("gameplay exposes dedicated intelligence and map regions", html.includes('class="intel-rail"') && html.includes('class="mission-stage"') && html.includes('id="station-map-title"'));
check("context rail has a live mission heading", html.includes('class="context-rail-header"') && htmlIds.has("context-panel-title"));
check("dynamic role controls join the command group", htmlIds.has("action-controls") && js.includes("getElementById('action-controls')?.appendChild(sabBtn)") && js.includes("getElementById('action-controls')?.appendChild(inspectBtn)"));
check("responsive gameplay rails are styled", css.includes("#screen-game .intel-rail") && css.includes("#screen-game .mission-stage") && css.includes("#screen-game .side-panel { width: 100%; max-width: none; flex: 0 0 auto; }"));
check("desktop board has a dedicated full-width track", css.includes("grid-template-columns: minmax(0, 1fr);") && css.includes("width: min(100%, 940px);") && css.includes("#screen-game .station-map {\n  width: 100%;"));
check("clue feed remains compact beside the board", css.includes("--intel-rail-width: 260px") && css.includes("max-height: 252px;"));
check("header utilities remain in one aligned row", css.includes("grid-template-columns: minmax(0, 1fr) auto max-content;") && css.includes("flex-wrap: nowrap;"));

console.log("=== 16. crew communications are acknowledged and live ===");
check("chat composer uses native submit semantics", html.includes('id="chat-composer"') && html.includes('onsubmit="return sendChat(event)"'));
check("chat composer exposes connection status", htmlIds.has("chat-link-status") && htmlIds.has("chat-send"));
check("chat composer protects an undelivered draft", js.includes("pendingChatMessage") && js.includes("CHAT_DELIVERY_TIMEOUT_MS") && js.includes("restorePendingChatMessage") && js.includes("removePendingChatMessage"));
check("chat composer reflects connection and sabotage state", js.includes("function updateChatConnectionState()") && js.includes("G.activeSabotage?.type === 'comms'"));
check("living crew chat is relayed room-wide", engineJs.includes("function emitCrewChat") && engineJs.includes("emitCrewChat(roomId, state"));
check("chat deliveries and failures are correlated to the sender", engineJs.includes('context: "chat"') && engineJs.includes('"chat_delivered"') && js.includes("socket.on('chat_delivered'"));
check("communications console has dedicated composer styling", css.includes(".chat-input-shell") && css.includes(".chat-link-status"));

console.log("=== 17. permanent mission exit is explicit and lifecycle-safe ===");
check("gameplay HUD exposes a dedicated exit control", htmlIds.has("btn-exit-game") && html.includes("requestGameExit()"));
check("exit confirmation dialog has accessible semantics", htmlIds.has("game-exit-dialog") && html.includes('aria-labelledby="game-exit-title"') && htmlIds.has("btn-confirm-game-exit"));
check("exit dialog handles pending state and keyboard focus", js.includes("function setGameExitPending") && js.includes("function closeGameExitDialog") && js.includes("isGameExitOpen"));
check("permanent exit is wired end-to-end", js.includes("socket.emit('exit_game'") && js.includes("socket.on('left_game'") && engineJs.includes('socket.on("exit_game"') && engineJs.includes('socket.emit("left_game"'));
check("permanent departure clears owned resources", engineJs.includes("function permanentlyRemovePlayer") && engineJs.includes("clearPlayerActiveTasks(roomId, player.id)") && engineJs.includes("taskSystem.redistributeTasks"));
check("empty-room cleanup owns game and sabotage state", engineJs.includes("function cleanupEmptyRoom") && engineJs.includes("gameState.deleteRoom(roomId)") && engineJs.includes("sabotageSystem.cleanupRoom(roomId)"));
check("role reveal timer is lifecycle-owned", engineJs.includes("const roleRevealTimer = setTimeout") && engineJs.includes("roomTimers.set(roomId, roleRevealTimer)"));
check("exit dialog and HUD control are styled responsively", css.includes(".game-exit-dialog") && css.includes("#screen-game .game-exit") && css.includes("--hud-utility-width: 178px"));

console.log(failures === 0 ? "ALL STATIC VERIFICATION PASSED" : failures + " FAILURES");
process.exit(failures === 0 ? 0 : 1);
