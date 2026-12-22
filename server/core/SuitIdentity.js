// Public cosmetic identity only. A seat remains reserved for its current member.
const validLook = look => typeof look === 'string' && /^[0-5][0-5][0-4][0-5]$/.test(look);
const validSeat = seat => Number.isInteger(seat) && seat >= 0 && seat < 15;
function appearance(player) {
  return { look: validLook(player?.look) ? player.look : '0000', ...(validSeat(player?.crewSeat) ? { crewSeat: player.crewSeat } : {}) };
}
function ensureSeats(players) {
  const used = new Set(), missing = [];
  for (const p of players) {
    if (validSeat(p.crewSeat) && !used.has(p.crewSeat)) used.add(p.crewSeat);
    else missing.push(p);
  }
  for (const p of missing) {
    const seat = Array.from({length:15}, (_,i)=>i).find(i=>!used.has(i));
    if (seat !== undefined) { p.crewSeat = seat; used.add(seat); }
  }
}
module.exports = { validLook, validSeat, appearance, ensureSeats };
