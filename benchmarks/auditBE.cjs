'use strict';
const fs=require('node:fs');
const bins={};
for(let i=1;i<=100;i++){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 if(g.openingIndex!==3100+Math.floor((i-1)/2))throw Error('Unexpected opening index');
 for(const m of g.moves){
  if(m.model!=='v67'||m.legalMoves<=1)continue;
  const k=m.search.riskFactor;
  if(![0.75,0.96,1,1.32].includes(k)||!Number.isFinite(m.search.riskScore))throw Error('Missing risk telemetry');
  const b=bins[k]??={moves:0,ms:0,eligible:0,drops:0};
  b.moves++;b.ms+=m.ms;
  if(Number.isFinite(m.nextTurnLoss)){
   b.eligible++;
   if(Math.abs(m.search.score)<=250&&m.nextTurnLoss>=40)b.drops++;
  }
 }
}
console.log('Allocation',JSON.stringify(bins));
fs.writeFileSync('allocation.json',JSON.stringify(bins,null,2));
