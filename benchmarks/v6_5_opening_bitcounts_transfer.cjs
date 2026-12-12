'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);
 return c;
}
const cs=[instance(process.argv[2]),instance(process.argv[3])];
const fens=require('./v6_5_lazy_residual_roots.json').fixtures;assert.equal(fens.length,96);
function probe(c,fixture){
 const g=new c.Chess();
 for(const m of fixture.opening.split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 g.armxObservationStartPly=g.historyStack.length;
 for(const m of fixture.moves.split(' ').filter(Boolean))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}));
 const fen=g.fen(),before=JSON.stringify([[...g.positionCounts],g.historyStack]);
 c.stonefishV65ResetSearch();
 const raw=c.stonefishV65EvaluateRaw(g);
 const start=performance.now();
 const m=c.getStonefishV65Move(g,{nodes:262144,depth:20});
 const ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([[...g.positionCounts],g.historyStack]),before);assert.ok(m&&g.move(m));assert.ok(s.nodes>0);
 return {ms,raw,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.depth};
}
// Warm both instances identically for engineering throughput only.
for(const c of cs)for(const f of fens)probe(c,f);
const rows=[];
for(let rep=0;rep<3;rep++)for(let i=0;i<fens.length;i++){
 const out=[];
 for(const j of ((rep+i)%2?[1,0]:[0,1]))out[j]=probe(cs[j],fens[i]);
 const {ms:a,...control}=out[0],{ms:b,...candidate}=out[1];
 assert.deepEqual(candidate,control,'Search changed at fixture '+i);
 rows.push([a,b]);console.log(JSON.stringify({type:'paired',rep,i,controlMs:a,candidateMs:b,nodes:control.nodes}));
}
const sum=j=>rows.reduce((s,r)=>s+r[j],0);
console.log(JSON.stringify({type:'summary',pairs:rows.length,controlMs:sum(0),candidateMs:sum(1),speedup:sum(0)/sum(1),exactSearchParity:true}));
