'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {buildWorkerBundle} = require('../worker-assets.cjs');
const fs = require('node:fs');
const path = require('node:path');

test('Vanguard and Reserve have separate search and reset state', () => {
  const ctx = vm.createContext({performance,atob,console});
  ctx.self = ctx;
  ctx.importScripts = () => vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../diagnostic-worker.js'),'utf8'),ctx);
  const game = vm.runInContext('new Chess()',ctx);
  const before = game.fen();
  const a = ctx.engineFor('white','v67reserve');
  const b = ctx.engineFor('black','v67vanguard');
  const move = a.move(game,{nodes:16384});
  assert.ok(a.search().nodes>0);
  assert.equal(b.search(),null);
  assert.equal(game.fen(),before);
  assert.ok(game.move(move));
  assert.ok(game.move(b.move(game,{nodes:16384})));
  const previous=b.search();
  a.reset();
  assert.equal(b.search(),previous);
  assert.equal(vm.runInContext('typeof workerModels.v67reserve',ctx),'function');
});
test('Vanguard evaluates coordinated attack positions differently and preserves pawn draws',()=>{
  const ctx=vm.createContext({performance,atob,console});
  ctx.self=ctx;
  vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
  const Chess=vm.runInContext('Chess',ctx);
  const reserve=ctx.createStonefishV67ReserveEngine();
  const game=new Chess('6k1/5ppp/8/4N3/2B5/3Q4/8/6K1 w - - 0 1');
  assert.ok(reserve.evaluate(game)<ctx.createStonefishV67VanguardEngine().evaluate(game));
  assert.equal(reserve.evaluate(new Chess('6k1/8/7P/6K1/8/8/8/8 b - - 14 63')),0);
});
