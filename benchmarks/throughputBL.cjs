'use strict';
const fs=require('node:fs');
for(const folder of ['deep','.']){
 const stats={};let guard=0,verify=0;
 for(let i=1;i<=100;i++){
  const g=JSON.parse(fs.readFileSync(folder+'/game-'+i+'.json'));
  for(const m of g.moves){
   const z=m.search;
   if(m.legalMoves===1||!Number.isFinite(z?.nodes)||!Number.isFinite(z?.depth))continue;
   const r=stats[m.model]??={moves:0,nodes:0,ms:0,depth:0};
   if(folder==='.'&&m.model==='v67'&&!Number.isFinite(z.extraEffort))throw Error('Missing budget telemetry');
   guard+=Number(!!z.deepGuard);verify+=Number(!!z.deepVerify);r.moves++;r.nodes+=z.nodes;r.ms+=m.ms;r.depth+=z.depth;
  }
 }
 console.log('Activation',folder,guard,verify);
 for(const [model,r] of Object.entries(stats)){
  console.log('Throughput',folder,model,JSON.stringify({moves:r.moves,nps:Math.round(1000*r.nodes/r.ms),
    nodesPerMove:Math.round(r.nodes/r.moves),depth:+(r.depth/r.moves).toFixed(2),ms:+(r.ms/r.moves).toFixed(1)}));
 }
}
