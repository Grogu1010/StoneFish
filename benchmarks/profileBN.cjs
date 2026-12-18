'use strict';
const fs=require('node:fs'),bins={};
for(let i=1;i<=100;i++){
 const g=JSON.parse(fs.readFileSync('game-'+i+'.json'));
 for(const m of g.moves){
  if(m.model!=='v67'||m.legalMoves===1)continue;
  const z=m.search,v=Math.abs(z.score);
  for(const group of ['all',v<=155?'close':v<=400?'medium':'large',z.race?'race':z.deepVerify?'verify':'normal',
   z.extraEffort===1?'base':z.extraEffort>=1.84?'full':'taper',m.phase,
   z.riskFactor===1.32?'high':z.riskFactor===0.75?'low':'other',
   z.convergenceExit?'earlyExit':'fullTime']){
   const b=bins[group]??={n:0,ms:0,d:0,drops:0};
   b.n++;b.ms+=m.ms;b.d+=z.depth;
   if(v<250&&m.nextTurnLoss>=60)b.drops++;
  }
 }
}
for(const [name,b] of Object.entries(bins)) console.log('Profile',name,b.n,Math.round(b.ms/b.n),+(b.ms/bins.all.ms).toFixed(3),+(b.d/b.n).toFixed(2),b.drops);
