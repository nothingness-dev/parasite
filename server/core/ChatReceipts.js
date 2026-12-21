// Receipts follow the authoritative round across socket replacements.
// Keep them out of snapshots and never cache message contents.
const rounds = new WeakMap();

function receipts(state, playerId, channel) {
  let round = rounds.get(state);
  if (!round) rounds.set(state, round = new Map());
  const key = channel + ":" + playerId;
  if (!round.has(key)) round.set(key, new Map());
  return round.get(key);
}

function remember(history, id, count) {
  if (!id || !count) return;
  history.set(id, count);
  if (history.size > 128) history.delete(history.keys().next().value);
}

module.exports = { receipts, remember };
