// Receipts follow the authoritative round across socket replacements and restarts.
// Only bounded message IDs and recipient counts are stored; never cache message text.
const rounds = new WeakMap();
const MAX_RECEIPTS = 128;

function receipts(state, playerId, channel) {
  let round = rounds.get(state);
  if (!round) rounds.set(state, round = new Map());
  const key = channel + ":" + playerId;
  if (!round.has(key)) round.set(key, new Map());
  return round.get(key);
}

function remember(history, id, count) {
  if (!id || !Number.isSafeInteger(count) || count <= 0) return;
  history.set(id, count);
  if (history.size > MAX_RECEIPTS) history.delete(history.keys().next().value);
}

function exportReceipts(state) {
  const round = rounds.get(state);
  if (!round || round.size === 0) return null;
  const out = {};
  for (const [key, history] of round.entries()) {
    if (!history.size) continue;
    out[key] = [...history.entries()].slice(-MAX_RECEIPTS);
  }
  return Object.keys(out).length ? out : null;
}

function importReceipts(state, saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
  const round = new Map();
  for (const [key, entries] of Object.entries(saved)) {
    if (!/^(crew|ghost):[A-Za-z0-9_-]+$/.test(key) || !Array.isArray(entries)) continue;
    const history = new Map();
    for (const pair of entries.slice(-MAX_RECEIPTS)) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [id, count] = pair;
      if (typeof id === "string" && id.length > 0 && id.length <= 128) remember(history, id, count);
    }
    if (history.size) round.set(key, history);
  }
  if (round.size) rounds.set(state, round);
}

module.exports = { receipts, remember, exportReceipts, importReceipts };
