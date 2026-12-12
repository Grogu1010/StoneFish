'use strict';
// Diagnostic-only root eligibility audit. No speed comparison: tracing
// modifies wall-clock overhead. Replay exact histories cold and warmed.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_capture_minus_roots.json');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
 'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext([...files,process.argv[2]].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
const [offset='0',stride='1']=process.argv.slice(3);
assert.ok(Number.isInteger(+offset)&&Number.isInteger(+stride)&&+stride>0&&+offset>=0&&+offset<+stride);
function replay(f,warm){
 const g=new c.Chess(),play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
 const snapshot=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
 f.opening.split(' ').filter(Boolean).forEach(play);g.armxObservationStartPly=g.historyStack.length;
 const moves=f.moves.split(' ').filter(Boolean);c.stonefishV65ResetSearch();
 for(let i=0;i<moves.length;i++){
  if(warm&&i>=moves.length-8&&(moves.length-i)%2===0){const before=snapshot();assert.ok(c.getStonefishV65Move(g));assert.equal(snapshot(),before)}
  play(moves[i]);
 }
 const before=snapshot(),m=c.getStonefishV65Move(g),s=c.SF65_LAST_SEARCH;
 assert.ok(m);assert.equal(snapshot(),before);assert.ok(g.move(m));g.undo();assert.equal(snapshot(),before);
 assert.ok(Array.isArray(s.proofBlockerTrace));
 return {move:m.from+m.to+(m.promotion||''),score:s.score,depth:s.fullRootDepth,
  nodes:s.nodes,confirmed:s.allRivalConfirmed||0,attempts:s.allRivalAttempts||0,trace:s.proofBlockerTrace};
}
for(let i=+offset;i<fixtures.length;i+=+stride)for(const warm of [false,true]){
 const f=fixtures[i];console.log(JSON.stringify({type:'blockers',id:f.id,index:i,warm,...replay(f,warm)}));
}
