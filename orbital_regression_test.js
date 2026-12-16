const test = require('node:test');
const assert = require('node:assert/strict');
const RoomManager = require('./server/rooms/RoomManager');

test('lowering capacity cannot strand an overfull lobby or apply partial edits', () => {
  const rooms = new RoomManager();
  rooms.createRoom('ORBIT7', {id:'host'});
  for (let id=1;id<5;id++) rooms.addPlayer('ORBIT7', {id});
  assert.throws(() => rooms.updateSettings('ORBIT7',{maxPlayers:4, taskCount:8}), /capacity/i);
  assert.equal(rooms.getSettings('ORBIT7').taskCount,3);
  assert.equal(rooms.updateSettings('ORBIT7',{maxPlayers:5}).maxPlayers,5);
  assert.equal(rooms.isRoomFull('ORBIT7'),true);
});
