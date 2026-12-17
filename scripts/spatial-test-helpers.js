const assert=require('node:assert/strict');
const P=require('../public/js/room-paths');
const Constants=require('../server/utils/Constants');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function event(socket,name,predicate=()=>true,timeout=15000){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{socket.off(name,handler);reject(new Error('Timeout '+name));},timeout);
  function handler(data){if(predicate(data)){clearTimeout(timer);socket.off(name,handler);resolve(data);}}
  socket.on(name,handler);
});}
async function walk(socket,roomId,playerId,room,point){
  const requestId=require('node:crypto').randomUUID();
  const ack=event(socket,'room_walk',d=>d.playerId===playerId&&d.room===room&&d.requestId===requestId);
  socket.emit('walk_in_room',{roomId,playerId,room,point,requestId});
  const motion=await ack;await pause(motion.duration+100);return motion.to;
}
async function travel(player,roomId,target,mapId='station_core'){
  const socket=player.socket||player.s,id=player.playerId||player.id;
  player.room=player.room||'Lab';
  while(player.room!==target){
    const adjacency=Constants.MAPS[mapId].adjacency,queue=[[player.room]],seen=new Set();let route;
    while(queue.length){const path=queue.shift(),last=path.at(-1);if(last===target){route=path;break;}if(seen.has(last))continue;seen.add(last);for(const next of adjacency[last])queue.push([...path,next]);}
    const next=route[1];
    await walk(socket,roomId,id,player.room,P.actionPoint(P.layout(player.room,mapId),'exit',next));
    if(player.movedAt)await pause(Math.max(0,2100-(Date.now()-player.movedAt)));
    const moved=event(socket,'room_moved',d=>d.currentRoom===next);
    socket.emit('move_to_room',{roomId,playerId:id,targetRoom:next});
    const arrival=(await moved).interior?.to;
    const destination=P.layout(next,mapId),door=P.actionPoint(destination,'exit',player.room);
    assert(P.pointValid(destination,arrival)&&P.distance(arrival,door)>1&&P.inReach(destination,arrival,door,'exit'),
      'Room arrival should land on open floor within reach of its door');
    player.room=next;player.movedAt=Date.now();
  }
}
module.exports={P,pause,event,walk,travel};
