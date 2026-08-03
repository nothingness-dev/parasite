const fs = require('fs');
const path = 'C:/Users/asus/OneDrive/Desktop/parasite/public/js/client.js';
let c = fs.readFileSync(path, 'utf8');

const reps = [
  ["icon.textContent  = '🧑\\u200d🚀'", "icon.innerHTML = icon('human',40)"],
  ["icon.textContent  = '🦠'", "icon.innerHTML = icon('parasite',40)"],
  ["Lab:'🔬'", "Lab:icon('lab',20)"],
  ["Reactor:'⚡'", "Reactor:icon('reactor',20)"],
  ["Security:'🎥'", "Security:icon('security',20)"],
  ["Storage:'📦'", "Storage:icon('storage',20)"],
  ["MedBay:'💉'", "MedBay:icon('medbay',20)"],
  ["Communications:'📡'", "Communications:icon('comms',20)"],
  ["'⚡ SABOTAGE'", "icon('sabotage',16)+' SABOTAGE'"],
  ["'🔒'", "icon('lock',20)"],
  ["'💀 You are dead.", "icon('skull',16)+' You are dead."],
];

let count = 0;
for (const [from, to] of reps) {
  if (c.includes(from)) {
    c = c.split(from).join(to);
    count++;
  }
}

fs.writeFileSync(path, c);
console.log('Applied ' + count + ' simple replacements');
