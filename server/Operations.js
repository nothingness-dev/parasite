// Time and spatial decisions shared by the engine and deterministic tests.
function progress(move,now){
  return Math.max(0,Math.min(1,1-(move.endsAt-now)/move.duration));
}

function cabin(move,now){
  const t=progress(move,now);
  const x=move.turnAt==null?t:move.turnAt*(1-t)/(1-move.turnAt);
  return {x,lane:move.lane||0,returning:move.turnAt!=null};
}

function steer(move,command,now){
  if(!move?.passageId||move.passageId!==command.passageId||now>=move.endsAt||
      move.turnAt!=null||now-(move.inputAt||0)<75)return false;
  const t=progress(move,now);
  if(command.action==='return'&&t<.70)move.turnAt=t;
  else if(command.action==='north'||command.action==='south'){
    move.lane=Math.max(-1,Math.min(1,(move.lane||0)+(command.action==='north'?-1:1)));
    // A pressure pad rewards taking the marked lane before the midpoint.
    if(t>=.12&&t<=.62&&move.lane===move.pad)move.charged=true;
  }else return false;
  move.inputAt=now;
  return true;
}

function advanceRepair(repair,now,helpers,deadline){
  // Work is integrated only over intervals already spent at this console.
  const dt=Math.max(0,now-repair.last);
  repair.work+=dt*repair.rate;
  repair.last=now;
  repair.rate=helpers>0?1.5:1;
  return {percent:Math.min(100,repair.work*100/repair.required),
    expired:now>=deadline,complete:now<deadline&&repair.work>=repair.required};
}

function collectSample(task,tasks){
  if(!tasks.includes(task)||task.minigame!=='scan'||task.isFake||!task.transfer||task.stage===2)return false;
  const id=task.id;
  Object.assign(task,{id:id+'_delivery',stage:2,room:'Lab',minigame:'delivery',name:'Seal sample · Lab'});
  return true;
}

module.exports={progress,cabin,steer,advanceRepair,collectSample};
