const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.join(__dirname, "public", "js", "sound.js"), "utf8");
let failures = 0;

function check(label, condition, extra) {
  console.log(`${condition ? "PASS" : "FAIL"} - ${label}${extra ? ` ${JSON.stringify(extra)}` : ""}`);
  if (!condition) failures++;
}

function loadAudio(savedSettings, prefersReducedMotion = false) {
  const listeners = new Map();
  const mediaQuery = {
    matches: prefersReducedMotion,
    addEventListener: () => {},
  };
  const store = new Map();
  if (savedSettings !== undefined) store.set("parasite_audio_settings_v1", JSON.stringify(savedSettings));
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
  };
  const document = {
    addEventListener: (type, handler) => listeners.set(type, handler),
  };
  const window = {
    document,
    localStorage: storage,
    matchMedia: () => mediaQuery,
  };
  const context = { window, document, localStorage: storage, console, JSON, Math, Number, Object, Promise, Set };
  vm.runInNewContext(source, context, { filename: "sound.js" });
  return { api: window.ParasiteAudio, store };
}

const malformed = loadAudio({ muted: "yes", volume: "not-a-number", reducedAudio: "true", channels: { footsteps: "bad", equipment: 9, ambient: -2, danger: null } }).api;
check("malformed saved settings fall back safely", !malformed.isMuted() && malformed.getVolume() === 0.6 && !malformed.isReducedAudio());
check("malformed saved channels normalize safely", malformed.getChannelVolume("footsteps") === 0.8 && malformed.getChannelVolume("equipment") === 1 && malformed.getChannelVolume("ambient") === 0 && malformed.getChannelVolume("danger") === 0.75);

malformed.setVolume("invalid");
check("invalid runtime volume preserves the last valid value", malformed.getVolume() === 0.6);
malformed.setVolume(2);
check("volume is clamped to the upper bound", malformed.getVolume() === 1);
malformed.setVolume(-1);
check("volume is clamped to the lower bound", malformed.getVolume() === 0);

const reducedBySystem = loadAudio(undefined, true).api;
check("reduced audio follows reduced-motion preference by default", reducedBySystem.isReducedAudio());
reducedBySystem.setReducedAudio(false);
check("explicit reduced-audio preference overrides the system", !reducedBySystem.isReducedAudio());

const channelEnv = loadAudio(undefined, false);
const chAudio = channelEnv.api;
check("footstep cues route to footsteps bus", chAudio._routeOf("footstep") === "footsteps" && chAudio._routeOf("grate") === "footsteps");
check("equipment and UI cues route to equipment bus", chAudio._routeOf("hatch") === "equipment" && chAudio._routeOf("taskComplete") === "equipment" && chAudio._routeOf("click") === "equipment");
check("alarm and danger cues route to danger bus", chAudio._routeOf("sabotageAlarm") === "danger" && chAudio._routeOf("reactorMeltdown") === "danger" && chAudio._routeOf("meetingCalled") === "danger");

chAudio.setChannelVolume("footsteps", 0.25);
chAudio.setChannelVolume("equipment", 1.5);
chAudio.setChannelVolume("ambient", -0.5);
chAudio.setChannelVolume("danger", 0.9);
const savedAfter = JSON.parse(channelEnv.store.get("parasite_audio_settings_v1"));
const reloaded = loadAudio(savedAfter, false).api;
check("independent channels persist and clamp across reload",
  reloaded.getChannelVolume("footsteps") === 0.25 &&
  reloaded.getChannelVolume("equipment") === 1 &&
  reloaded.getChannelVolume("ambient") === 0 &&
  reloaded.getChannelVolume("danger") === 0.9);

reloaded.setMix(0.4, 0.5, 0.6);
check("backwards-compatible setMix updates channels",
  reloaded.getChannelVolume("ambient") === 0.4 &&
  reloaded.getChannelVolume("equipment") === 0.5 &&
  reloaded.getChannelVolume("footsteps") === 0.5 &&
  reloaded.getChannelVolume("danger") === 0.6);

reloaded.setMuted(true);
check("muted state toggles independently of channel levels", reloaded.isMuted() && reloaded.getChannelVolume("danger") === 0.6);

console.log(failures === 0 ? "ALL AUDIO ACCESSIBILITY TESTS PASSED" : `${failures} AUDIO ACCESSIBILITY TESTS FAILED`);
process.exit(failures === 0 ? 0 : 1);
