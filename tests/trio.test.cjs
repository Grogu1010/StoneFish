'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {buildWorkerBundle}=require('../worker-assets.cjs');

test('all challenger engines search legally and reset independently',()=>{
  const ctx=vm.createContext({performance,atob,console});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const game=vm.runInContext('new Chess()',ctx);
  const results=new Set();
  const before=game.fen();
  for(const name of ['Relay','Stride','Anchor']){
    const fn=vm.runInContext('workerModels.v67'+name.toLowerCase(),ctx);
    const move=fn(game,{nodes:16384});
    assert.equal(game.fen(),before);
    assert.ok(game.move(move));
    game.undo();
    const info=ctx['SF67'+name+'_LAST_SEARCH'];
    assert.ok(info.nodes>0 && Number.isFinite(info.score));
    results.add(info);
  }
  assert.equal(results.size,3);
  ctx.stonefishV67RelayResetSearch();
  assert.equal(ctx.SF67Relay_LAST_SEARCH,null);
  assert.ok(ctx.SF67Stride_LAST_SEARCH && ctx.SF67Anchor_LAST_SEARCH);
});
