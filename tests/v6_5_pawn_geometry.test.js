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
test('PawnGeometry preserves unaffected evaluation and deterministic fixed-work results',()=>{
 const a=ctx(),b=ctx({now:()=>999999});
 for(const f of positions){
  const value=a.stonefishV65EvaluateRaw(new a.Chess(f));
  if(f===positions[3])assert.equal(value,770);else assert.equal(value,a.stonefishV64EvaluateRaw(new a.Chess(f)));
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

test('pawn geometry handles corner fortress and capture, preserves color symmetry',()=>{
 const c=ctx();
 const raw=f=>c.stonefishV65EvaluateRaw(new c.Chess(f));
 assert.equal(raw('k7/P7/2K5/8/8/8/8/8 w - - 0 1'),0);
 assert.equal(raw('8/8/8/5P2/6k1/8/5K2/8 b - - 0 1'),0);
 assert.equal(raw('4k3/7K/8/8/8/8/4p3/8 b - - 0 1'),770);
 const f='8/8/7k/5P2/8/5K2/8/8 w - - 0 69';
 assert.ok(raw(f)>=0&&raw(f)<=240);
});
