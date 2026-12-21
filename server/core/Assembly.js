// The hall has its own coordinates. No room physics or role data crosses this boundary.
const slots = new WeakMap();
function layout(crew) {
  const available = new Set(Array.from({length:25}, (_,i)=>(i+5)%25));
  for (const member of crew) available.delete(slots.get(member)?.cell);
  return crew.map(member => {
    if (!slots.has(member)) {
      const cell = available.values().next().value;
      available.delete(cell);
      slots.set(member, {cell, last:0});
    }
    const {cell} = slots.get(member);
    return {id:member.id, x:cell%5, y:Math.floor(cell/5)};
  });
}
function step(crew, id, direction, now=Date.now()) {
  const moves = {Left:[-1,0], Right:[1,0], Up:[0,-1], Down:[0,1]};
  if (typeof direction !== 'string' || !Object.hasOwn(moves,direction)) return;
  const players = layout(crew);
  const index = players.findIndex(p=>p.id===id);
  if (index<0) return;
  const slot = slots.get(crew[index]);
  if (now-slot.last<100) return;
  slot.last=now;
  const self = players[index];
  const [dx,dy] = moves[direction];
  const x = self.x + dx, y = self.y + dy;
  if (x<0 || x>4 || y<0 || y>4 || players.some(p=>p.x===x && p.y===y)) return;
  slot.cell=y*5+x;
  self.x=x;
  self.y=y;
  return players;
}
module.exports={layout,step};
