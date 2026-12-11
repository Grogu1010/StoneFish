'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures,sourceRun}=require('./v6_5_confidence_transfer_fixtures.json');
const common=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n;\n');
function instance(file){
 const c=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext(common+'\n;\n'+fs.readFileSync(file,'utf8')+'\n;globalThis.Chess=Chess;',c);return c;
}
const c=instance(process.argv[2]);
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
 return {fen,ms,move:m.from+m.to+(m.promotion||''),score:s.score,nodes:s.nodes,depth:s.fullRootDepth,learnedProofAttempts:s.learnedProofAttempts||0,learnedProofConfirmed:s.learnedProofConfirmed||0,proofWorkAudit:s.proofWorkAudit||[]};
}

const rows=[];
for(let i=0;i<fixtures.length;i++){
 const f=fixtures[i],p=probe(c,f,false);
 for(const a of p.proofWorkAudit){
  assert.ok(a.calls.length<=a.rootLen);
  assert.ok(a.calls.every(c=>c.nodes>=0&&Number.isFinite(c.score)));
  if(a.confirmed)assert.ok(a.calls.length===a.rootLen&&a.calls.every(c=>c.passed));
  rows.push({...a,i,gameId:f.gameId,ms:p.ms,totalNodes:p.nodes});
 }
 console.log(JSON.stringify({type:'root',i,gameId:f.gameId,ms:p.ms,nodes:p.nodes,attempts:p.proofWorkAudit.length,proofs:p.proofWorkAudit}));
}
const calls=rows.flatMap(r=>r.calls),sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
console.log(JSON.stringify({type:'summary',positions:fixtures.length,attempts:rows.length,confirmed:rows.filter(r=>r.confirmed).length,learnedAttempts:rows.filter(r=>r.learned).length,learnedConfirmed:rows.filter(r=>r.learned&&r.confirmed).length,calls:calls.length,oneNode:calls.filter(c=>c.nodes<=1).length,incumbentNodes:sum(calls.filter(c=>c.index===0),'nodes'),rivalNodes:sum(calls.filter(c=>c.index!==0),'nodes'),failedIncumbent:rows.filter(r=>!r.calls[0]?.passed).length,failedRival:rows.filter(r=>r.calls[0]?.passed&&r.calls.slice(1).some(c=>!c.passed)).length,incomplete:rows.filter(r=>!r.confirmed&&r.calls.every(c=>c.passed)).length,note:'Diagnostic natural replays; one-node responses are compatible with immediate cache or pruning returns, not proof of which.'}));
