'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const files=['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js','models/v6_5.js'];
const code=files.map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n;\n')+'\n;globalThis.Chess=Chess;';
function ctx(clock=performance){const c=vm.createContext({console,performance:clock,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});vm.runInContext(code,c);return c;}
const positions=[
 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
 'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
 '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
 '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
 'r5k1/5p1p/6p1/6N1/8/1Q6/5PPP/6K1 w - - 0 1'
];
const uci=m=>m.from+m.to+(m.promotion||'');
function probe(c,fen){
 const g=new c.Chess(fen), before=JSON.stringify([...g.positionCounts]);
 const m=c.getStonefishV65Move(g,{nodes:32768,depth:12});
 const s=c.SF65_LAST_SEARCH;
 assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),before);
 assert.ok(m&&g.move(m));assert.ok(s.nodes>0&&s.nodes<=32768);
 return {move:uci(m),score:s.score,nodes:s.nodes,depth:s.depth};
}
test('mopup candidate preserves unaffected evaluation and deterministic fixed-work results',()=>{
 const a=ctx(),b=ctx({now:()=>999999});
 for(const f of positions){
  if(f===positions[3])continue;
  assert.equal(a.stonefishV65EvaluateRaw(new a.Chess(f)),a.stonefishV64EvaluateRaw(new a.Chess(f)));
 }
 const results=positions.map(f=>probe(a,f));
 for(let i=positions.length-1;i>=0;i--)assert.deepEqual(probe(b,positions[i]),results[i]);
 assert.equal(results[4].move,'d1d8');assert.equal(results[5].move,'b3f7');
 assert.ok(results[4].score>29000&&results[5].score>29000);
});
test('default live search remains legal and preserves history',()=>{
 const c=ctx();
 c.stonefishZeroEndings=new Proxy({},{get(){throw Error('pre-solved move access');}});
 for(const fen of positions){
  const g=new c.Chess(fen),history=JSON.stringify([...g.positionCounts]);
  const m=c.getStonefishV65Move(g);
  assert.equal(g.fen(),fen);assert.equal(JSON.stringify([...g.positionCounts]),history);
  assert.ok(c.SF65_LAST_SEARCH.nodes>0);assert.ok(g.move(m));
 }
});

test('pure pawn versus bare king uses normal pawn-race evaluation',()=>{
 const c=ctx();
 const affected=[
  'k7/P7/2K5/8/8/8/8/8 w - - 0 1',
  '8/8/8/8/8/2k5/p7/K7 b - - 0 1'
 ];
 const unaffected=[
  'k7/P7/2K5/8/8/4B3/8/8 w - - 0 1',
  '8/8/4b3/8/8/2k5/p7/K7 b - - 0 1',
  '8/8/4k3/8/8/2N1N3/8/4K3 w - - 0 1',
  '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1',
  '8/8/4k3/8/8/2B1N3/8/4K3 w - - 0 1',
  '8/8/4k3/8/8/2BB4/8/4K3 w - - 0 1',
  '8/8/4k3/8/8/2R5/2P5/4K3 w - - 0 1'
 ];
 for(const f of affected){
  const old=c.stonefishV64EvaluateRaw(new c.Chess(f)),next=c.stonefishV65EvaluateRaw(new c.Chess(f));
  console.log(JSON.stringify({type:'mopup',fen:f,old,next}));
  assert.ok(next<old-100,'Expected less inflated score: '+f);
 }
 for(const f of unaffected){
  const old=c.stonefishV64EvaluateRaw(new c.Chess(f)),next=c.stonefishV65EvaluateRaw(new c.Chess(f));
  assert.equal(next,old,'Preserve known mating-material score: '+f);
 }
});
