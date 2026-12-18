'use strict';
const fs=require('node:fs'),vm=require('node:vm'),build=require('./tableBJ.cjs');
const sizes=[2,4];
const engines=sizes.map(size=>{
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(build(size),ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return (line,fen,depth)=>{
  const b=new Chess();
  e.stonefishV67ResetSearch();
  const turns=[];
  for(let i=0;i<=line.length;i++){
   const remaining=line.length-i;
   if(remaining<=6 && remaining%2===0){
    const before=b.fen(),t=performance.now();
    const m=e.getStonefishV67Move(b,{depth,requireFullDepth:true});
    const ms=performance.now()-t,s=e.SF67_LAST_SEARCH;
    if(!m||b.fen()!==before||!new Chess(before).move(m))throw Error('Illegal or changed board');
    turns.push({ms,depth:s.depth,nodes:s.nodes,move:m.from+m.to+(m.promotion||'')});
   }
   if(!remaining)break;
   const u=line[i];
   if(!b.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'}))throw Error('Replay failed');
  }
  if(b.fen()!==fen)throw Error('FEN mismatch');
  return turns;
 };
});
const rows=[];
for(let i=1+Number(process.argv[2]);i<=100;i+=4){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const candidates=g.moves.filter(m=>m.legalMoves>2&&Math.abs(m.search.score)<250&&m.ply>=20);
 if(!candidates.length)continue;
 const m=candidates[i*37%candidates.length],depth=m.ply>70?16:14;
 const data={};
 for(let k=0;k<2;k++){
  const j=(k+rows.length)%2;
  data[sizes[j]]=engines[j](g.opening.concat(g.moves.slice(0,g.moves.indexOf(m)).map(z=>z.move)),m.fen,depth);
 }
 rows.push({i,depth,data});
}
fs.writeFileSync('table-'+process.argv[2]+'.json',JSON.stringify(rows));
