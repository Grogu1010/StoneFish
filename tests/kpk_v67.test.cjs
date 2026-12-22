'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildKPK } = require('../scripts/kpk_v67.cjs');

const ctx = vm.createContext({ Buffer, performance });
for (const file of ['StonefishChess.js','models/v6_7.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file),'utf8'),ctx);
}
const Chess = vm.runInContext('Chess', ctx);

test('KPK generator and embedded table agree across all normalised entries', () => {
  const distances = buildKPK();
  assert.equal(distances.filter(Boolean).length, 111282);
  assert.equal(distances.reduce((a,b)=>Math.max(a,b),0), 38);
  const src = fs.readFileSync(path.join(__dirname,'../models/v6_7.js'),'utf8');
  const bytes = Buffer.from(src.match(/__WASM_B64_START__ \*\/\s*'([^']+)'/)[1],'base64');
  const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  const embedded = new Uint8Array(instance.exports.memory.buffer,0xe90000,distances.length);
  assert.deepEqual(embedded,distances);
});

test('drawn pawn endings from mirrored games do not receive a winning bonus', () => {
  for (const fen of [
    '6k1/8/7P/6K1/8/8/8/8 b - - 14 63',
    '8/7k/7P/7K/8/8/8/8 b - - 6 182',
    '8/8/8/8/8/1pk5/8/1K6 w - - 16 103'
  ]) {
    const game = new Chess(fen);
    assert.equal(ctx.stonefishV67EvaluateRaw(game),0);
    const move = ctx.getStonefishV67Move(game,{nodes:32768});
    assert.equal(ctx.SF67_LAST_SEARCH.score,0);
    assert.ok(game.move(move));
    assert.equal(ctx.stonefishV67EvaluateRaw(game),0);
  }
});

test('winning promotions, turn and colour symmetry', () => {
  for (const fen of ['8/4P3/4K3/8/8/8/8/2k5 w - - 0 1','8/8/8/8/8/4k3/4p3/2K5 b - - 0 1']) {
    const game = new Chess(fen);
    assert.equal(ctx.stonefishV67EvaluateRaw(game),896);
    const mv = ctx.getStonefishV67Move(game,{nodes:32768});
    assert.ok(['q','r'].includes(mv.promotion));
    assert.ok(game.move(mv));
  }
  assert.equal(ctx.stonefishV67EvaluateRaw(new Chess('8/4P3/4K3/8/8/8/8/2k5 b - - 0 1')),-892);
});

test('king opposition depends on turn and only one move keeps the win', () => {
  const game = new Chess('8/8/4k3/8/3K4/4P3/8/8 w - - 0 1');
  const wins = game.fastMoves().filter(raw => {
    const child = new Chess(game.fen());
    child._applyRaw(raw, true);
    return ctx.stonefishV67EvaluateRaw(child) < 0;
  });
  assert.equal(wins.length,1);
  const move = ctx.getStonefishV67Move(game,{nodes:32768});
  assert.equal(move.from + move.to, 'd4e4');
  assert.ok(game.move(move));
  assert.ok(ctx.stonefishV67EvaluateRaw(game)<0);
  assert.equal(ctx.stonefishV67EvaluateRaw(new Chess('8/8/4k3/8/4K3/4P3/8/8 w - - 0 1')),0);
});
