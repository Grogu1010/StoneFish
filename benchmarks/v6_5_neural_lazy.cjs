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
const files=process.argv.slice(2);assert.equal(files.length,3);
const cs=files.map(instance);
const fens=require('./v6_5_deep_replay.json').concat(require('./v6_5_repetition_replay.json'));
function probe(c,fixture){
 const g=new c.Chess();
 for(const m of fixture.opening.split(' '))assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4)}));
 g.armxObservationStartPly=g.historyStack.length;
 for(const m of fixture.moves)assert.ok(g.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})}));
 const fen=g.fen(),before=JSON.stringify([...g.positionCounts]);
 const start=performance.now();
 const m=c.getStonefishV65Move(g,{nodes:262144,depth:20});
 const ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);assert.ok(m&&g.move(m));assert.ok(s.nodes>0);
 return {ms,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.depth};
}
const sums=[0,0,0];let nodes=0,cases=0;
for(let i=0;i<fens.length;i++){
 const r=[];
 for(let j=0;j<3;j++){const k=(j+i)%3;r[k]=probe(cs[k],fens[i]);}
 const {ms,...expected}=r[0];
 for(let j=0;j<3;j++){const {ms,...actual}=r[j];assert.deepEqual(actual,expected,'Probe altered search at fixture '+i+' variant '+j);sums[j]+=ms;}
 nodes+=r[0].nodes;cases++;
 console.log(JSON.stringify({type:'fixture',i,controlMs:r[0].ms,eagerShadowMs:r[1].ms,lazyShadowMs:r[2].ms,nodes:r[0].nodes}));
}
console.log(JSON.stringify({type:'summary',cases,nodes,controlMs:sums[0],eagerShadowMs:sums[1],lazyShadowMs:sums[2],eagerShadowOverheadPct:100*(sums[1]/sums[0]-1),lazyShadowOverheadPct:100*(sums[2]/sums[0]-1),lazySpeedup:sums[1]/sums[2],note:'Identical fixed-work diagnostic on CloseProof-derived kernels, synthetic network output computed on classical cache misses and discarded; search score unchanged. Not a live neural speed or strength result.'}));
