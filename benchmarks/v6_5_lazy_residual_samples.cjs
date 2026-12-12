'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixtures}=require('./v6_5_lazy_residual_roots.json');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
const [parent,candidate,offset='0',stride='1']=process.argv.slice(2);
assert.ok(Number.isInteger(+offset)&&Number.isInteger(+stride)&&+stride>0&&+offset>=0&&+offset<+stride);
function load(f){const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext([...files,f].map(x=>fs.readFileSync(x,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);return c;}
const cs=[load(parent),load(candidate)];
function probe(c,f){
 const g=new c.Chess(),play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
 f.opening.split(' ').filter(Boolean).forEach(play);g.armxObservationStartPly=g.historyStack.length;
 f.moves.split(' ').filter(Boolean).forEach(play);
 const snap=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before=snap();
 c.stonefishV65ResetSearch();const m=c.getStonefishV65Move(g,{nodes:262144,depth:20}),s=c.SF65_LAST_SEARCH;
 assert.ok(m);assert.equal(snap(),before);assert.ok(g.move(m));g.undo();assert.equal(snap(),before);
 return {move:m.from+m.to+(m.promotion||''),score:s.score,depth:s.fullRootDepth,nodes:s.nodes,rows:s.lazyResidualRows,seen:s.lazyResidualSeen};
}
let total=0,roots=0;const out=fs.createWriteStream('lazy-residual-'+offset+'.jsonl');
for(let i=+offset;i<fixtures.length;i+=+stride){
 const f=fixtures[i],a=probe(cs[0],f),b=probe(cs[1],f);
 const {rows:ar,seen:as,...control}=a,{rows,seen,...test}=b;
 assert.deepEqual(test,control,'Diagnostic changed decision at root '+i);
 assert.ok(Array.isArray(rows)&&rows.length%16===0&&rows.length/16<=4096);
 assert.equal(rows.length/16,Math.min(4096,Math.floor(seen/32)));
 for(let j=0;j<rows.length;j+=16){const v=rows.slice(j,j+16);assert.ok(v.every(Number.isInteger));assert.ok(v[1]===1||v[1]===-1);out.write(JSON.stringify({group:f.group,root:i,values:v})+'\n');}
 total+=rows.length/16;roots++;
 console.log(JSON.stringify({type:'sample',index:i,group:f.group,game:f.gameId,rows:rows.length/16,seen,nodes:b.nodes}));
}
out.end();console.log(JSON.stringify({type:'summary',roots,samples:total,exactParity:true}));
