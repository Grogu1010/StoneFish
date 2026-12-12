'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
const fixtures=require('./v6_5_lazy_residual_roots.json').fixtures.filter(f=>f.band==='middle');
function load(f){const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext([...files,f].map(x=>fs.readFileSync(x,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);return c;}
const cs=process.argv.slice(2).map(load);assert.equal(cs.length,2);
function probe(c,f){
 const g=new c.Chess(),play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
 f.opening.split(' ').filter(Boolean).forEach(play);g.armxObservationStartPly=g.historyStack.length;
 f.moves.split(' ').filter(Boolean).forEach(play);
 const snap=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before=snap();
 c.stonefishV65ResetSearch();const m=c.getStonefishV65Move(g,{nodes:262144,depth:20}),s=c.SF65_LAST_SEARCH;
 assert.ok(m);assert.equal(snap(),before);assert.ok(g.move(m));g.undo();assert.equal(snap(),before);
 return {move:m.from+m.to+(m.promotion||''),score:s.score,depth:s.fullRootDepth,nodes:s.nodes,
  keeps:s.qCheckDeltaKeeps||0,profile:s.qAuditProfile};
}
const totals={keeps:0,sampled:0,legal:0,checks:0,nonchecks:0,illegal:0};
for(let i=0;i<fixtures.length;i++){
 const f=fixtures[i],a=probe(cs[0],f),b=probe(cs[1],f);
 const {profile:p,...control}=a,{profile,...candidate}=b;assert.deepEqual(candidate,control,'Mismatch at '+i);
 const [sampled,legal,checks,nonchecks,illegal]=profile;
 assert.equal(sampled,Math.floor(b.keeps/256));assert.equal(legal,checks+nonchecks);assert.equal(sampled,legal+illegal);
 for(const [k,v] of Object.entries({keeps:b.keeps,sampled,legal,checks,nonchecks,illegal}))totals[k]+=v;
 console.log(JSON.stringify({type:'audit',i,gameId:f.gameId,keeps:b.keeps,sampled,legal,checks,nonchecks,illegal}));
}
assert.ok(totals.sampled>=100);
console.log(JSON.stringify({type:'summary',roots:fixtures.length,...totals,actualCheckRate:totals.checks/Math.max(1,totals.legal),exactParity:true}));
