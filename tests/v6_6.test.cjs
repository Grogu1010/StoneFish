'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { buildWorkerBundle } = require('../worker-assets.cjs');

function worker(bundled) {
  // Freeze elapsed time for deterministic search regression tests only.
  const ctx = vm.createContext({ atob, Buffer, console, performance: {now: () => 0}, postMessage() {} });
  ctx.self = ctx;
  ctx.importScripts = (...urls) => {
    for (const url of urls) {
      const file = url.split('?')[0].replace(/^\.\//, '');
      const code = bundled && file === 'test-worker.js'
        ? buildWorkerBundle(file)
        : fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
      vm.runInContext(code, ctx, {filename:file});
    }
  };
  ctx.importScripts('diagnostic-worker.js');
  return ctx;
}

for (const bundled of [false,true]) {
  test('diagnostic workers load isolated v6.6 and v6.5 engines, bundled=' + bundled, () => {
    const ctx = worker(bundled);
    const game = vm.runInContext('new Chess()',ctx);
    const a = ctx.engineFor('white','v66'), b = ctx.engineFor('black','v65');
    const first = a.move(game,{nodes:16384});
    assert.equal(a.search().armxVariant,'1.5-ultra-v66');
    assert.equal(b.search(),null);
    assert.equal(ctx.uci(first),ctx.uci(b.move(game,{nodes:16384})));
    assert.equal(b.search().armxVariant,'1.5-ultra-v65');
    assert.ok(game.move(first));
    assert.throws(()=>a.move(game,{nodes:0}), /nodes must/);
  });
}

test('game 3, move 30: verify the retreat without corrupting history', () => {
  const ctx = worker(true);
  const game = vm.runInContext('new Chess()',ctx);
  const moves = 'b1c3 g8f6 c3b5 f6g4 g1f3 e7e5 e2e4 f8b4 f1c4 c7c6 b5c3 e8g8 e1g1 d7d5 e4d5 e5e4 c3e4 c6d5 c4d5 d8d5 d2d3 c8f5 c2c4 d5d8 h2h3 g4f6 d1b3 b8c6 c1g5 a7a5 g5f6 g7f6 a2a3 a5a4 b3c2 b4e7 a1d1 c6e5 c2e2 f8e8 e2e3 f5g6 f1e1 d8a5 e3e2 a5b6 f3h4 b6d4 h4g6 h7g6 e2c2 f6f5 e4c3 e7h4 e1e2 e8d8 c3b5 d4c5';
  for (const m of moves.split(' ')) assert.ok(game.move({from:m.slice(0,2),to:m.slice(2)}));
  game.armxObservationStartPly = 10;
  const before = game.fen(), counts = [...game.positionCounts];
  const engine = ctx.engineFor('white','v66');
  const move = engine.move(game);
  assert.equal(ctx.uci(move),'e2d2');
  assert.ok(engine.search().reversal.alternative > engine.search().reversal.original);
  assert.equal(game.fen(),before);
  assert.deepEqual([...game.positionCounts],counts);
  assert.equal(game.historyStack.length,58);
});

test('forced defences and checkmate do not trigger extra searches', () => {
  const ctx = worker(false);
  const engine = ctx.engineFor('white','v66');
  const game = vm.runInContext("new Chess('7k/8/6K1/8/8/8/8/R7 b - - 0 1')",ctx);
  assert.equal(ctx.uci(engine.move(game)),'h8g8');
  assert.equal(engine.search().nodes,1);
  game.load('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(engine.move(game),null);
  assert.equal(engine.search(),null);
});
