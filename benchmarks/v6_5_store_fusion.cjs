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
const files=process.argv.slice(2);assert.equal(files.length,4);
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
// Warm both instances identically for engineering throughput only.
for(const c of cs)for(const f of fens)probe(c,f);
const rows=[];
const labels=['StaticContext','StaticStore','TTStore','Combined'];
for(let rep=0;rep<4;rep++)for(let i=0;i<fens.length;i++){
 const out=[];
 for(let j=0;j<4;j++){const k=(rep+i+j)%4;out[k]=probe(cs[k],fens[i]);}
 const {ms,...control}=out[0];
 for(let k=1;k<4;k++){const {ms,...candidate}=out[k];assert.deepEqual(candidate,control,'Search changed at fixture '+i+' variant '+labels[k]);}
 rows.push(out.map(r=>r.ms));console.log(JSON.stringify({type:'paired',rep,i,ms:out.map(r=>r.ms),nodes:control.nodes}));
}
const totals=labels.map((_,j)=>rows.reduce((s,r)=>s+r[j],0));
console.log(JSON.stringify({type:'summary',pairs:rows.length,labels,totals,speedups:totals.map(t=>totals[0]/t),exactSearchParity:true,note:'Engineering throughput only; fixed work, not natural game strength.'}));
