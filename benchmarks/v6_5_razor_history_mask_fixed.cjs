'use strict';
// Paired cold default replays, full recorded history. No artificial limits.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_razor_cost_roots.json');
const [parent,candidate,offset='0',stride='1']=process.argv.slice(2);
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function engine(model) {
  const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...files,model].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
  return c;
}
const engines=[engine(parent),engine(candidate)];
function replay(c,f) {
  const g=new c.Chess(), play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  f.opening.split(' ').filter(Boolean).forEach(play);
  g.armxObservationStartPly=g.historyStack.length;
  f.moves.split(' ').filter(Boolean).forEach(play);
  const snapshot=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
  const before=snapshot();
  play(f.played);g.undo();assert.equal(snapshot(),before);
  c.stonefishV65ResetSearch();
  const start=performance.now(),m=c.getStonefishV65Move(g,{nodes:262144,depth:24}),ms=performance.now()-start,s=c.SF65_LAST_SEARCH;
  assert.equal(snapshot(),before);
  assert.ok(g.move(m));
  return {move:m.from+m.to+(m.promotion||''),ms,nodes:s.nodes,score:s.score,depth:s.fullRootDepth,
    proof:s.allRivalConfirmed||0,strict:s.stableDefenseAttempts||0,strictPassed:s.stableDefenseConfirmed||0,razorProbes:s.razorOneProbes||0,razorRescues:s.razorOneRescues||0,captureHints:s.captureHints||0,captureHintProbes:s.captureHintProbes||0,
    draw:g.positionCounts.get(g.fastPositionKey())>=3};
}
const totals={parent:0,candidate:0,agree:0,hints:0,probes:0,n:0,razorProbes:0,razorRescues:0};
assert.ok(Number.isInteger(+offset)&&Number.isInteger(+stride)&&+stride>0&&+offset>=0&&+offset<+stride);
for(let i=+offset;i<fixtures.length*2;i+=+stride) {
  const f=fixtures[i%fixtures.length],r=[];
  for(const j of (i+Math.floor(i/fixtures.length))%2?[1,0]:[0,1])r[j]=replay(engines[j],f);
  const [a,b]=r;
  assert.deepEqual([b.move,b.score,b.depth,b.nodes,b.draw],[a.move,a.score,a.depth,a.nodes,a.draw],`fixed-work mismatch at ${i}`);
  totals.parent+=a.ms;totals.candidate+=b.ms;totals.agree+=Number(a.move===b.move);
  totals.hints+=b.captureHints;totals.probes+=b.captureHintProbes;totals.n++;totals.razorProbes+=b.razorProbes;totals.razorRescues+=b.razorRescues;
  console.log(JSON.stringify({type:'replay',index:i,id:f.gameId,kind:f.kind,sourceScore:f.selfScore,parent:a,candidate:b}));
}
console.log(JSON.stringify({type:'summary',...totals,speed:totals.parent/totals.candidate}));
