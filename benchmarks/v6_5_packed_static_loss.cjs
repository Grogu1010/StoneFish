'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures,sourceRun}=require('./v6_5_packed_static_loss_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;
}
const files=process.argv.slice(2);assert.equal(files.length,3);
const names=['CloseProof','StaticContext','PackedV4'];
const cs=files.map(instance);
function probe(c,f,warm){
 const g=new c.Chess();
 const move=m=>assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}),m);
 f.opening.split(' ').forEach(move);g.armxObservationStartPly=g.historyStack.length;
 const moves=f.moves?f.moves.split(' '):[];
 c.stonefishV65ResetSearch();
 for(let i=0;i<moves.length;i++){
  if(warm&&i>=Math.max(0,moves.length-8)&&(moves.length-i)%2===0){
   const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);
   assert.ok(c.getStonefishV65Move(g));
   assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);
  }
  move(moves[i]);
 }
 const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);

 const start=performance.now(),m=c.getStonefishV65Move(g),ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);assert.ok(m&&g.move(m));assert.ok(s.nodes>0);
 return {fen,ms,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.fullRootDepth,sharp:!!s.sharpContext,convergence:!!s.convergenceExit,proofNodes:s.allRivalNodes||0,proofConfirmed:s.allRivalConfirmed||0};
}
const rows=[],refs=names.map(()=>[]);
for(let i=0;i<fixtures.length;i++){
 const f=fixtures[i],out=[];
 for(let step=0;step<names.length;step++){const j=(step+i)%names.length;out[j]=probe(cs[j],f,false);}
 const row={type:'packed-static-loss-replay',i,gameId:f.gameId,recorded:f.played,results:Object.fromEntries(names.map((n,j)=>[n,out[j]]))};
 rows.push(row);console.log(JSON.stringify(row));
 for(let j=0;j<names.length;j++)refs[j].push({...f,kind:'cold-'+names[j],played:out[j].move,selfScore:out[j].score,ms:out[j].ms,depth:out[j].depth});
}
for(let j=0;j<names.length;j++)fs.writeFileSync('benchmarks/packed-static-loss-'+names[j]+'.json',JSON.stringify({sourceRun,fixtures:refs[j]}));
const totalMs=Object.fromEntries(names.map(n=>[n,rows.reduce((s,r)=>s+r.results[n].ms,0)]));
const packedSpeedup=Object.fromEntries(names.slice(0,2).map(n=>[n,totalMs[n]/totalMs.PackedV4]));
console.log(JSON.stringify({type:'summary',positions:rows.length,totalMs,packedSpeedup,moveAgreement:Object.fromEntries(names.slice(0,2).map(n=>[n,rows.filter(r=>r.results[n].move===r.results.PackedV4.move).length])),note:'Selected early turning points from four actual PackedV4 losses against StaticContext; cold replays are not exact live-state reproductions or independent match evidence.'}));
