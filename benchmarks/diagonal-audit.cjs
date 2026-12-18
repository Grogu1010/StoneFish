'use strict';
const fs=require('node:fs');
const toIndex=s=>s.charCodeAt(0)-97+8*(+s[1]-1);
const colour=s=>(s^(s>>3))&1;
let turns=0,orders=0,plans=0,trades=0,offers=0,chain=0,pushes=0,preferred=0,linked=0;
const traded=new Set(),patterns=new Set();
for(let i=1;i<=100;i++){
 const g=JSON.parse(fs.readFileSync('game-'+i+'.json'));
 for(const [ix,m] of g.moves.entries()){
  if(m.model!=='v67'||m.legalMoves<=1)continue;
  const s=m.search;
  if(s.armxVersion!=='1.6')throw Error('Inactive controller');
  turns++;orders+=Number(s.strategyChanges>0);
  const from=toIndex(m.move.slice(0,2)),to=toIndex(m.move.slice(2,4));
  const b=m.fen.split(' ')[0].split('/').reverse().join('').replace(/[1-8]/g,n=>'.'.repeat(+n));
  const own=m.color==='w'?'P':'p';
  if(s.tradeSquare>=0){
   plans++;
   if(from===s.tradeSquare&&/[bn]/i.test(b[to])){
    offers++;
    const reply=g.moves[ix+1];
    if(reply&&toIndex(reply.move.slice(2,4))===to){trades++;traded.add(i)}
   }
  }
  if(s.pawnColour>=0){
   chain++;
   if(b[from]===own&&m.move.length===4){
    pushes++;
    if(colour(to)===s.pawnColour){
     preferred++;
     if([-9,-7,7,9].some(d=>to+d!==from&&Math.abs(((to+d)&7)-(to&7))===1&&b[to+d]===own)){
      linked++;if(traded.has(i))patterns.add(i);
     }
    }
   }
  }
 }
}
const stats={turns,orders,plans,offers,trades,chain,pushes,preferred,linked,linkedAfterDirectTrade:patterns.size};
console.log('Strategy',JSON.stringify(stats));
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\nStrategy data\n\n'+JSON.stringify(stats)+'\n');
