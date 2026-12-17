'use strict';
const fs=require('node:fs');
const games=Array.from({length:100},(_,i)=>JSON.parse(fs.readFileSync('games/game-'+(i+1)+'.json')));
for(const ply of [20,40,60,80,100]){
 const bins={};
 for(const g of games){
  const ix=g.moves.findIndex(m=>m.ply>=ply);
  const sample=ix<0?[]:g.moves.slice(ix,ix+2);
  const scores=sample.map(m=>m.playerWhiteScore*(g.white==='v67'?1:-1));
  const group=sample.length!==2||sample.some(m=>m.legalMoves<=1||!Number.isFinite(m.playerWhiteScore))?'missing':
    scores.every(s=>Math.abs(s)<=100)?'close':scores.every(s=>s>100)?'ahead':scores.every(s=>s< -100)?'behind':'mixed';
  const row=bins[group]??=[0,0,0];
  row[g.result==='1/2-1/2'?1:((g.result==='1-0')===(g.white==='v67'))?0:2]++;
 }
 console.log('Phase',ply,JSON.stringify(bins));
}
