const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('./public/js/room-paths');
const {MAPS,ROOMS}=require('./server/utils/Constants');
for(const id of Object.keys(MAPS)){
  test(id+' has bounded steering, solid machines and accessible doors',()=>{
    for(const name of ROOMS){
      const scene=P.layout(name,id);
      const origin=P.project(scene,{x:440,y:300});
      const halt=P.steer(scene,origin,{x:0,y:0});
      assert.equal(halt.duration,0);
      assert.throws(()=>P.steer(scene,origin,{x:NaN,y:1}));
      for(const other of MAPS[id].adjacency[name]){
        const door=P.actionPoint(scene,'exit',other);
        assert(P.inReach(scene,P.exitLanding(scene,other),door,'exit'));
      }
      for(let a=0;a<32;a++){
        let p=origin;
        for(let i=0;i<16;i++){
          const m=P.steer(scene,p,{x:100*Math.sin(a),y:100*Math.cos(a)},0);
          assert(m.path.slice(1).every((point,j)=>P.segmentClear(scene,m.path[j],point)));
          assert(P.distance(p,m.to)<=64.801);
          for(const hz of [30,60,90,120,144]){
            const step=P.distance(p,P.sample(m,1000/hz));
            assert(step<=360/hz+.001);
          }
          p=m.to;
        }
      }
    }
  });
}
