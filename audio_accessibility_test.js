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
  const storage = {
    getItem: () => savedSettings === undefined ? null : JSON.stringify(savedSettings),
    setItem: () => {},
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
  return window.ParasiteAudio;
}

const malformed = loadAudio({ muted: "yes", volume: "not-a-number", reducedAudio: "true" });
check("malformed saved settings fall back safely", !malformed.isMuted() && malformed.getVolume() === 0.6 && !malformed.isReducedAudio());

malformed.setVolume("invalid");
check("invalid runtime volume preserves the last valid value", malformed.getVolume() === 0.6);
malformed.setVolume(2);
check("volume is clamped to the upper bound", malformed.getVolume() === 1);
malformed.setVolume(-1);
check("volume is clamped to the lower bound", malformed.getVolume() === 0);

const reducedBySystem = loadAudio(undefined, true);
check("reduced audio follows reduced-motion preference by default", reducedBySystem.isReducedAudio());
reducedBySystem.setReducedAudio(false);
check("explicit reduced-audio preference overrides the system", !reducedBySystem.isReducedAudio());

console.log(failures === 0 ? "ALL AUDIO ACCESSIBILITY TESTS PASSED" : `${failures} AUDIO ACCESSIBILITY TESTS FAILED`);
process.exit(failures === 0 ? 0 : 1);
