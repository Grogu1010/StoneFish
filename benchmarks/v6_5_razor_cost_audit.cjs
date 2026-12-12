'use strict';
// Profile exact fixed-work search; do not report instrumented wall time.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const all=[...require('./v6_5_razor_cost_roots.json').fixtures,...require('./v6_5_razor_transfer_oracle.json').fixtures];
const fixtures=[...new Map(all.map(f=>[f.opening+' '+f.moves,f])).values()];
const groups=[...new Set(fixtures.map(f=>f.opening))].sort();
const [parent,candidate]=process.argv.slice(2);
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function engine(model){
 const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
 vm.runInContext([...files,model].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);return c;
}
const engines=[engine(parent),engine(candidate)];
function search(c,f){
 const g=new c.Chess(),play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
 f.opening.split(' ').filter(Boolean).forEach(play);g.armxObservationStartPly=g.historyStack.length;
 f.moves.split(' ').filter(Boolean).forEach(play);
 const snapshot=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
 const before=snapshot();c.stonefishV65ResetSearch();
 const m=c.getStonefishV65Move(g,{nodes:524288,depth:24}),s=c.SF65_LAST_SEARCH;
 assert.equal(snapshot(),before);assert.ok(m&&g.move(m));
 return {move:m.from+m.to+(m.promotion||''),score:s.score,depth:s.fullRootDepth,nodes:s.nodes,probes:s.razorOneProbes||0,rescues:s.razorOneRescues||0,audit:s.razorAudit};
}
const bins=()=>Array.from({length:48},()=>Array(5).fill(0));
const aggregate={train:bins(),validation:bins()},counts={train:0,validation:0};
let totalNodes=0;
for(const [i,f] of fixtures.entries()){
 const [a,b]=engines.map(c=>search(c,f));
 const parity=x=>[x.move,x.score,x.depth,x.nodes,x.probes,x.rescues];
 assert.deepEqual(parity(b),parity(a),'fixture '+i);
 assert.equal(b.audit?.length,48,'audit missing');
 assert.equal(b.audit.reduce((s,r)=>s+r[0],0),b.probes);
 assert.equal(b.audit.reduce((s,r)=>s+r[1],0),b.rescues);
 for(const r of b.audit)assert.ok(r.every(Number.isInteger)&&r.every(v=>v>=0)&&r[1]+r[4]<=r[0]);
 assert.ok(b.audit.reduce((s,r)=>s+r[2]+r[3],0)<=b.nodes);
 const split=groups.indexOf(f.opening)%4===0?'validation':'train';
 counts[split]++;totalNodes+=b.nodes;
 for(let j=0;j<48;j++)for(let k=0;k<5;k++)aggregate[split][j][k]+=b.audit[j][k];
 console.log(JSON.stringify({type:'audit-root',i,gameId:f.gameId,kind:f.kind,split,nodes:b.nodes,probes:b.probes,rescues:b.rescues}));
}
for(const [split,rows] of Object.entries(aggregate))for(const [i,r] of rows.entries()){
 const [attempts,rescues,lowNodes,highNodes,aborts]=r;
 console.log(JSON.stringify({type:'razor-bin',split,site:i>=24?'full':'lazy',phase:['0-6','7-14','15+'][Math.floor(i%24/8)],gap:['0-31','32-95','96-191','192+'][Math.floor(i%8/2)],ttMove:Boolean(i%2),attempts,rescues,lowNodes,highNodes,aborts,rescueRate:rescues/Math.max(1,attempts-aborts)}));
}
console.log(JSON.stringify({type:'summary',fixtures:fixtures.length,groups:groups.length,counts,totalNodes,parity:fixtures.length,note:'Diagnostic scout cost only. Skipping a successful scout can be expensive; no speed improvement inferred.'}));
