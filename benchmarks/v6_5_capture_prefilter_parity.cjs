'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
const fixtures=[...require('./v6_5_defensive_roots.json').fixtures,...require('./v6_5_capture_hint_oracle.json').fixtures];
function engine(file){
  const c=vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...files,file].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
  return c;
}
const engines=process.argv.slice(2).map(engine);
assert.equal(engines.length,2);
function replay(c,f){
  const g=new c.Chess(), play=u=>assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  f.opening.split(' ').filter(Boolean).forEach(play);
  g.armxObservationStartPly=g.historyStack.length;
  f.moves.split(' ').filter(Boolean).forEach(play);
  const snap=()=>JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
  const before=snap();
  c.stonefishV65ResetSearch();
  const t=performance.now(),m=c.getStonefishV65Move(g,{nodes:1048576,depth:20}),ms=performance.now()-t,s=c.SF65_LAST_SEARCH;
  assert.equal(snap(),before);assert.ok(g.move(m));
  return {ms,skip:s.capturePrefilterSkips||0,move:m.from+m.to+(m.promotion||''),score:s.score,depth:s.fullRootDepth,
    nodes:s.nodes,hints:s.captureHints||0,probes:s.captureHintProbes||0};
}
let skips=0,probes=0,hints=0,parentMs=0,candidateMs=0;
for(let i=0;i<fixtures.length;i++){
  const f=fixtures[i],v=[];
  for(const j of i%2?[1,0]:[0,1])v[j]=replay(engines[j],f);
  const [{ms:a,skip:old,...parent},{ms:b,skip,...candidate}]=v;
  assert.deepEqual(candidate,parent,'Fixed-work mismatch at fixture '+i);
  assert.ok(skip>=0&&skip<=candidate.probes);skips+=skip;probes+=candidate.probes;hints+=candidate.hints;
  parentMs+=a;candidateMs+=b;
  console.log(JSON.stringify({type:'parity',i,skip,parentMs:a,candidateMs:b,...candidate}));
}
assert.ok(skips>0&&hints>0,'No meaningful exercised prefilter and capture-hint paths');
console.log(JSON.stringify({type:'summary',fixtures:fixtures.length,skips,probes,hints,parentMs,candidateMs,speed:parentMs/candidateMs,exactParity:true}));
