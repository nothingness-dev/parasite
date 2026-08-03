const fs = require('fs');
const c = fs.readFileSync('C:/Users/asus/OneDrive/Desktop/parasite/public/js/client.js', 'utf8');
const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2B50}\u{23ED}\u{23F3}\u{2696}\u{2622}\u{200D}]/gu;
const lines = c.split('\n');
lines.forEach((l, i) => {
  const m = [...l.matchAll(emojiRegex)];
  if (m.length > 0) console.log((i + 1) + ': ' + m.map(x => x[0]).join(', '));
});
