'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { buildWorkerBundle } = require('../worker-assets.cjs');

function worker(bundled) {
  const ctx = vm.createContext({ atob, Buffer, console, performance: { now: () => 0 }, postMessage() {} });
  ctx.self = ctx;
  ctx.importScripts = (...urls) => {
    for (const url of urls) {
      const file = url.split('?')[0].replace(/^\.\//, '');
      const code = bundled && file === 'test-worker.js'
        ? buildWorkerBundle(file)
        : fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
      vm.runInContext(code, ctx, { filename: file });
    }
  };
  ctx.importScripts('diagnostic-worker.js');
  return ctx;
}

function loadStandalone() {
  const ctx = vm.createContext({ atob, Buffer, console, performance });
  const root = path.join(__dirname, '..');
  vm.runInContext(fs.readFileSync(path.join(root, 'StonefishChess.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'models/v6_7.js'), 'utf8'), ctx);
  return ctx;
}

for (const bundled of [false, true]) {
  test('diagnostic workers isolate v6.7 and v6.6 engines, bundled=' + bundled, () => {
    const ctx = worker(bundled);
    const game = vm.runInContext('new Chess()', ctx);
    const a = ctx.engineFor('white', 'v67');
    const b = ctx.engineFor('black', 'v66');
    const first = a.move(game, { nodes: 16384 });
    assert.ok(first, 'v6.7 must return a move');
    assert.equal(a.search().armxVariant, 'v67');
    assert.equal(b.search(), null, 'v6.6 search state must stay isolated');
    assert.equal(ctx.globalThis?.SF67_LAST_SEARCH, undefined);
    const second = b.move(game, { nodes: 16384 });
    assert.ok(second, 'v6.6 must return a move');
    assert.equal(b.search().armxVariant, '1.5-ultra-v66');
    assert.ok(game.move(first));
    a.reset();
    assert.throws(() => a.move(game, { nodes: 0 }), /nodes must/);
  });
}

test('v6.7 default autonomous mode returns legal move without mutating position', () => {
  const ctx = loadStandalone();
  const game = vm.runInContext("new Chess('r1bqkb1r/pp1p1ppp/2n1pn2/2p5/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4')", ctx);
  const before = game.fen();
  const mv = ctx.getStonefishV67Move(game);
  assert.ok(mv && mv.from && mv.to);
  assert.equal(game.fen(), before);
  const info = ctx.SF67_LAST_SEARCH;
  assert.ok(info && info.armxVariant === 'v67');
  assert.ok(info.depth >= 6, 'autonomous search should reach meaningful depth');
  assert.ok(info.nodes > 0);
  assert.equal(info.evalCacheHits, 0);
  assert.equal(info.evalCacheMisses, 0);
  assert.ok(game.move(mv), 'returned move must be legal');
});

test('v6.7 raw eval symmetry and forced/checkmate handling', () => {
  const ctx = loadStandalone();
  const start = vm.runInContext('new Chess()', ctx);
  const e = ctx.stonefishV67EvaluateRaw(start);
  assert.ok(Number.isFinite(e) && Math.abs(e) < 60, 'start eval should be near equal');

  const forced = vm.runInContext("new Chess('7k/8/6K1/8/8/8/8/R7 b - - 0 1')", ctx);
  const fm = ctx.getStonefishV67Move(forced);
  assert.equal(fm.from + fm.to, 'h8g8');
  assert.equal(ctx.SF67_LAST_SEARCH.nodes, 1);

  const mate = vm.runInContext("new Chess('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')", ctx);
  assert.equal(ctx.getStonefishV67Move(mate), null);
  assert.equal(ctx.SF67_LAST_SEARCH, null);
});

test('v6.7 fixed-node search is deterministic across reset', () => {
  const ctx = loadStandalone();
  const game = vm.runInContext('new Chess()', ctx);
  ctx.stonefishV67ResetSearch();
  const m1 = ctx.getStonefishV67Move(game, { nodes: 16384 });
  const s1 = ctx.SF67_LAST_SEARCH;
  ctx.stonefishV67ResetSearch();
  const m2 = ctx.getStonefishV67Move(game, { nodes: 16384 });
  const s2 = ctx.SF67_LAST_SEARCH;
  assert.equal(m1.from + m1.to, m2.from + m2.to);
  assert.equal(s1.nodes, s2.nodes);
  assert.equal(s1.depth, s2.depth);
});
