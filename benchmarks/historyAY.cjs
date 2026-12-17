'use strict';
const fs=require('node:fs'), vm=require('node:vm');
require('./buildAY.cjs');
const original=fs.readFileSync('v6_7.js','utf8');
const anchor='for (const [key, cnt] of game.positionCounts.entries()) {';
if(original.split(anchor).length!==2)throw Error('History loop moved');
// Map iteration follows first insertion. Positions before the last
// irreversible move cannot recur. Keep a conservative suffix even if
// repeated positions mean the suffix contains extra keys.
const trimmed=original.replace(anchor,`let stale = game.positionCounts.size - (game.halfmove + 1);
        for (const [key, cnt] of game.positionCounts.entries()) {
          if (stale-- > 0) continue;`);
fs.writeFileSync('trimmed.js',trimmed);
function player(source){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(source,ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return (line,fen)=>{
   const game=new Chess();
   for(const m of line)if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
   if(game.fen()!==fen)throw Error('Replay failed');
   e.stonefishV67ResetSearch();
   const t=performance.now();
   const m=e.getStonefishV67Move(game,{nodes:262144});
   const elapsed=performance.now()-t;
   const {nodes,depth,score}=e.SF67_LAST_SEARCH;
   if(game.fen()!==fen || !game.move(m))throw Error('Illegal');
   return {key:JSON.stringify([m.from,m.to,m.promotion,nodes,depth,score]),elapsed};
 };
}
const players=[player(original),player(trimmed)];
let count=0,repeat=0,totals=[0,0],quicker=0;
for(const file of fs.readdirSync('games').filter(f=>f.endsWith('.json')).sort()){
 const g=JSON.parse(fs.readFileSync('games/'+file));
 if(!g.opening || !g.moves)continue;
 const i=g.moves.findIndex((m,j)=>j>=50 && m.legalMoves>1 && m.repetitionCount>=2);
 const j=i>=0?i:Math.min(g.moves.length-3,85);
 if(j<40 || g.moves[j].legalMoves<2)continue;
 const line=g.opening.concat(g.moves.slice(0,j).map(m=>m.move));
 const scores=[];
 for(const k of count%2?[1,0]:[0,1])scores[k]=players[k](line,g.moves[j].fen);
 if(scores[0].key!==scores[1].key)throw Error(file+JSON.stringify(scores));
 if(count>=4){
  scores.forEach((s,k)=>totals[k]+=s.elapsed);
  if(scores[1].elapsed<scores[0].elapsed)quicker++;
  if(i>=0)repeat++;
 }
 if(++count===68)break;
}
console.log('History comparison',JSON.stringify({count,repeat,quicker,totals,speed:totals[0]/totals[1]}));
if(count<40)throw Error('Insufficient replay coverage');
