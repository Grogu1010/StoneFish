'use strict';
const fs=require('node:fs'),vm=require('node:vm'),build=require('./tableBJ.cjs');
const sizes=[2,4,8,16];
const engines=sizes.map(size=>{
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(build(size),ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return (fen,depth)=>{
  const b=new Chess(fen);
  const t=performance.now();
  const m=e.getStonefishV67Move(b,{depth,nodes:8000000,requireFullDepth:true});
  const ms=performance.now()-t;
  const s=e.SF67_LAST_SEARCH;
  if(!m||b.fen()!==fen||!b.move(m))throw Error('Illegal or changed board');
  return {ms,depth:s.depth,nodes:s.nodes,score:s.score,move:m.from+m.to+(m.promotion||'')};
 };
});
const rows=[];
for(let i=1+Number(process.argv[2]);i<=100;i+=4){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const candidates=g.moves.filter(m=>m.legalMoves>2&&Math.abs(m.search.score)<250&&m.ply>=20);
 if(!candidates.length)continue;
 const m=candidates[i*37%candidates.length],depth=m.ply>70?16:14;
 const data={};
 for(let k=0;k<4;k++){
  const j=(k+rows.length)%4;
  data[sizes[j]]=engines[j](m.fen,depth);
 }
 rows.push({i,depth,data});
}
fs.writeFileSync('table-'+process.argv[2]+'.json',JSON.stringify(rows));
