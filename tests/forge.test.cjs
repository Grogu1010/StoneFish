'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {buildWorkerBundle}=require('../worker-assets.cjs');
test('Forge is distinct, plays legal moves and preserves the solved pawn draw',()=>{
  const ctx=vm.createContext({performance,atob,console});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const Chess=vm.runInContext('Chess',ctx);
  const game=new Chess('6k1/5ppp/8/4N3/2B5/3Q4/8/6K1 w - - 0 1');
  const forge=ctx.createStonefishV67ForgeEngine();
  assert.equal(forge.evaluate(game),ctx.stonefishV67EvaluateRaw(game));
  assert.equal(forge.evaluate(new Chess('6k1/8/7P/6K1/8/8/8/8 b - - 14 63')),0);
  const fn=vm.runInContext('workerModels.v67forge',ctx);
  const before=game.fen();
  const m=fn(game,{nodes:32768});
  assert.equal(game.fen(),before);
  assert.ok(game.move(m));
  assert.ok(ctx.SF67Forge_LAST_SEARCH.nodes>0);
  ctx.stonefishV67ForgeResetSearch();
  assert.equal(ctx.SF67Forge_LAST_SEARCH,null);
});

test('discovery needs an unblocked line to the correct slider',()=>{
  const {M}=require('../scripts/wasm_v67_layout.cjs');
  const {initV67TablesInWasmMemory}=require('../scripts/build_v6_7.cjs');
  const src=require('node:fs').readFileSync(require.resolve('../models/v6_7_forge.js'),'utf8');
  const bytes=Buffer.from(src.match(/'(AGFzb[^']*)'/)[1],'base64');
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  const buf=w.memory.buffer;
  initV67TablesInWasmMemory(buf);
  const board=new Int8Array(buf,M.board,64);
  new Int32Array(buf,M.params,16).set([1,0,-1,0,0,60,0,115,0,1,1,1,2,2,6]);
  board[0]=6; board[60]=-6; board[4]=4; board[28]=2;
  // Ne4-c5 uncovers the rook on e1 unless a pawn remains on e3.
  for (const blocked of [1,0]){
    board[20]=blocked;
    w.preparePosition(0,0);
    assert.equal(w.quietGivesCheckBeforeMake(28|(34<<6)|(2<<12)),1-blocked);
  }
});
