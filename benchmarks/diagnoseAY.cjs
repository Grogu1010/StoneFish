'use strict';
const fs=require('node:fs');
const games=Array.from({length:100},(_,i)=>JSON.parse(fs.readFileSync('games/game-'+(i+1)+'.json')));
const rows={},reasons={},swings=[];
for(const g of games){
 reasons[g.reason]=(reasons[g.reason]||0)+1;
 const lost=g.result==='1-0'?g.black:g.result==='0-1'?g.white:null;
 for(const key of ['v66','v67']){
  let found=false;
  for(const m of g.moves){
   if(m.model!==key || m.legalMoves<=1)continue;
   const s=m.search||{};
   const close=Math.abs(s.score)<=150;
   const swing=close && m.nextTurnLoss>=100;
   const first=swing && key===lost && !found;
   if(first){
    found=true;
    swings.push([key,g.jobId,m.ply,m.move,s.score,m.nextTurnLoss,s.depth,m.ms,m.fen]);
   }
   const groups=[m.phase,'total',close?'close':s.score>150?'ahead':'behind'];
   if(close){
    groups.push('close-'+m.phase,s.depth<14?'shallow':'deep');
    for(const k of ['refutation','recovery','runner','convergenceExit','rootInCheck','recoveredDepth','reducedRootDepth','aspirationResearches','stableExit'])if(s[k])groups.push(k);
   }
   for(const group of groups){
    const r=rows[key+' '+group]??={n:0,ms:0,depth:0,swings:0,first:0};
    r.n++;r.ms+=m.ms;r.depth+=s.depth;r.swings+=Number(swing);r.first+=Number(first);
   }
  }
 }
}
console.log('Outcomes',JSON.stringify(reasons));
for(const [name,r] of Object.entries(rows).sort())console.log('Group',name,r.n,Math.round(r.ms/r.n),+(r.depth/r.n).toFixed(2),r.swings,r.first);
fs.writeFileSync('diagnosis.json',JSON.stringify({rows,reasons,swings},null,2));
