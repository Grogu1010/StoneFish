'use strict';
const fs=require('node:fs'),rows=[];
for(let i=1;i<=100;i++){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const outcome=g.result==='1/2-1/2'?'draw':(g.result==='1-0')===(g.white==='v67')?'win':'loss';
 const m=g.moves.filter(x=>x.model==='v67'&&x.legalMoves>1);
 const active=m.filter(x=>Math.abs(x.search.score)<150);
 const repeat=m.filter(x=>x.repetitionCount>=2);
 const key=m.find((x,j)=>j>=1&&x.search.score<=-180&&m[j-1].search.score>-100);
 rows.push({i,outcome,early:m[0]?.search.score,repeat:repeat.length,escape:m.filter(x=>x.search.escape).length,
  equal:active.length,late:active.filter(x=>x.ply>60).length,
  advantage:m.filter(x=>x.search.score>=150).length,collapse:key?.ply,reason:g.reason});
}
for(const outcome of ['loss','win','draw']){
 const set=rows.filter(x=>x.outcome===outcome);
 const counts={};
 for(const k of ['repeat','escape','equal','late','advantage','collapse'])counts[k]=set.filter(r=>r[k]>0).length;
 console.log('Patterns',outcome,JSON.stringify({...counts,downEarly:set.filter(r=>r.early< -150).length,upEarly:set.filter(r=>r.early>150).length}));
}
fs.writeFileSync('opportunities.json',JSON.stringify(rows));
