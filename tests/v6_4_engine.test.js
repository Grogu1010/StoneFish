'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const sharedSources = [
  'StonefishChess.js',
  'ARMX/ARMX-preview.js',
  'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js',
  'ARMX/ARMX_1_5_Ultra.js',
  'models/v6_2.js',
  'models/v6_2_zero.js'
].map(read).join('\n;\n');

const v63Source = read('models/v6_3.js');
const v64Source = read('models/v6_4.js');

function createRuntime(clock = performance, { includeV63 = false } = {}) {
  const sources = [sharedSources];
  if (includeV63) sources.push(v63Source);
  sources.push(v64Source);
  const context = {
    console,
    performance: clock,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    TextEncoder,
    TextDecoder,
    atob,
    btoa
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(sources.join('\n;\n') + '\n;\nglobalThis.Chess = Chess;', context, { filename: 'v6_4-test-runtime.js' });
  return context;
}

test('v6.4 loads cleanly, returns legal moves on special rules, and does not mutate game state', () => {
  const ctx = createRuntime();
  const positions = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/ppppqppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 5',
    'rnbqkbnr/ppp2ppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
    '8/4P3/8/8/8/8/7k/4K3 w - - 0 1'
  ];

  for (const fen of positions) {
    const game = new ctx.Chess(fen);
    const move = ctx.getStonefishV64Move(game, { depth: 5, timeMs: 400 });
    assert.equal(game.fen(), fen, 'search must not mutate caller Chess state');
    assert.ok(move && move.from && move.to, `expected move for ${fen}`);
    assert.ok(game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' }));
    assert.ok(ctx.SF64_LAST_SEARCH);
    if (fen === positions[3]) {
      assert.equal(`${move.from}${move.to}${move.promotion}`, 'e7e8q');
    } else {
      assert.equal(ctx.SF64_LAST_SEARCH.armxVariant, '1.5-ultra-v64');
    }
  }

  const mated = new ctx.Chess('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert.equal(ctx.getStonefishV64Move(mated), null);
});

test('v6.4 solves forced mate-in-1 and mate-in-2 tactics decisively', () => {
  const ctx = createRuntime();

  const mateInOne = new ctx.Chess('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  const m1 = ctx.getStonefishV64Move(mateInOne, { depth: 6, timeMs: 400 });
  assert.equal(`${m1.from}${m1.to}`, 'd1d8');
  assert.ok(ctx.SF64_LAST_SEARCH.score > 29000, `expected mate score, got ${ctx.SF64_LAST_SEARCH.score}`);

  const mateInTwo = new ctx.Chess('r5k1/5p1p/6p1/6N1/8/1Q6/5PPP/6K1 w - - 0 1');
  const m2 = ctx.getStonefishV64Move(mateInTwo, { depth: 6, timeMs: 600 });
  assert.equal(`${m2.from}${m2.to}`, 'b3f7');
  assert.ok(ctx.SF64_LAST_SEARCH.score > 29000, `expected mate-in-2 score, got ${ctx.SF64_LAST_SEARCH.score}`);
});

test('v6.4 static eval cache records hits and reset clears tables cleanly', () => {
  const ctx = createRuntime();
  ctx.stonefishV64ClearEvalCache();
  const game = new ctx.Chess('r3k2r/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R2Q1RK1 w kq - 0 1');
  const s1 = ctx.stonefishV64EvaluateRaw(game);
  const s2 = ctx.stonefishV64EvaluateRaw(game);
  assert.equal(Number.isInteger(s1), true);
  assert.equal(s2, s1);
  const stats = ctx.stonefishV64EvalCacheStats();
  assert.ok(stats.hits >= 1, `expected eval cache hit, got ${JSON.stringify(stats)}`);

  ctx.stonefishV64ResetSearch();
  const afterReset = ctx.stonefishV64EvalCacheStats();
  assert.equal(afterReset.hits, 0);
  assert.equal(afterReset.misses, 0);
});

test('v6.4 fixed work enforces node limits deterministically across clocks and call order', () => {
  const opening = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const middlegame = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  let ticks = 1;
  const wallCtx = createRuntime(performance);
  const skewedCtx = createRuntime({ now: () => (ticks *= 2) });

  function search(ctx, fen, nodes) {
    const game = new ctx.Chess(fen);
    const move = ctx.getStonefishV64Move(game, { nodes, depth: 14, timeMs: 1 });
    const { ms, ...stats } = ctx.SF64_LAST_SEARCH;
    assert.equal(typeof ms, 'number');
    assert.equal(game.fen(), fen);
    assert.ok(game.move(move));
    assert.ok(stats.nodes <= nodes, `exceeded node limit ${nodes}: ${stats.nodes}`);
    return JSON.parse(JSON.stringify({ move, stats }));
  }

  const first = search(wallCtx, opening, 16384);
  const second = search(wallCtx, middlegame, 4096);
  assert.deepEqual(search(skewedCtx, middlegame, 4096), second);
  assert.deepEqual(search(skewedCtx, opening, 16384), first);
  assert.deepEqual(search(skewedCtx, opening, 16384), first);
  assert.throws(() => skewedCtx.getStonefishV64Move(new skewedCtx.Chess(), { nodes: 255 }), { name: 'RangeError' });
});

test('v6.4 searches fewer total nodes than v6.3 at fixed depth across representative positions', () => {
  const ctx = createRuntime(performance, { includeV63: true });
  const positions = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'
  ];

  // Warm up both WASM instances before measuring fixed-depth work.
  ctx.getStonefishV63Move(new ctx.Chess(), { depth: 4, timeMs: 5000 });
  ctx.getStonefishV64Move(new ctx.Chess(), { depth: 4, timeMs: 5000 });

  let v63Nodes = 0;
  let v64Nodes = 0;
  for (const fen of positions) {
    ctx.stonefishV64ResetSearch();
    const m63 = ctx.getStonefishV63Move(new ctx.Chess(fen), { depth: 8, timeMs: 60000 });
    const s63 = ctx.SF63_LAST_SEARCH;
    const m64 = ctx.getStonefishV64Move(new ctx.Chess(fen), { depth: 8, timeMs: 60000 });
    const s64 = ctx.SF64_LAST_SEARCH;
    assert.ok(m63 && m64);
    assert.equal(s63.depth, 8);
    assert.equal(s64.depth, 8);
    v63Nodes += s63.nodes;
    v64Nodes += s64.nodes;
  }
  assert.ok(v64Nodes < v63Nodes, `Expected v6.4 (${v64Nodes}) < v6.3 (${v63Nodes}) nodes at depth 8`);
});

test('v6.4 stays strictly isolated under the Developer Menu and wired in test-worker', async () => {
  const indexHtml = read('index.html');
  const appJs = read('app.js');
  const apiJs = read('stonefish-api.js');
  const nodeCjs = read('stonefish-node.cjs');
  const evalWorkerJs = read('eval-worker.js');
  const { manifest, buildWorkerBundle } = require('../worker-assets.cjs');

  const modelSelect = indexHtml.match(/<select id="model-select"[\s\S]*?<\/select>/)?.[0] || '';
  const watchWhite = indexHtml.match(/<select id="watch-white"[\s\S]*?<\/select>/)?.[0] || '';
  const watchBlack = indexHtml.match(/<select id="watch-black"[\s\S]*?<\/select>/)?.[0] || '';
  const devMenu = indexHtml.match(/<details class="developer-menu">[\s\S]*?<\/details>/)?.[0] || '';

  assert.equal(modelSelect.includes('v64') || modelSelect.includes('6.4'), false);
  assert.equal(watchWhite.includes('v64') || watchWhite.includes('6.4'), false);
  assert.equal(watchBlack.includes('v64') || watchBlack.includes('6.4'), false);
  assert.equal(devMenu.includes('id="play-dev-v64"'), true);
  assert.equal(devMenu.includes('value="v64"'), true);

  assert.match(appJs, /let selectedModel = 'v63'/);
  assert.equal(apiJs.includes('v64') || apiJs.includes('v6_4'), false);
  assert.equal(nodeCjs.includes('v64') || nodeCjs.includes('v6_4'), false);
  assert.equal(evalWorkerJs.includes('v64') || evalWorkerJs.includes('v6_4'), false);
  assert.equal(manifest['eval-worker.js'].includes('models/v6_4.js'), false);
  assert.equal(manifest['test-worker.js'].includes('models/v6_4.js'), true);

  const messages = [];
  const bundle = buildWorkerBundle('test-worker.js');
  const wCtx = vm.createContext({
    console,
    performance,
    atob,
    btoa,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    location: { search: '?v=test' },
    postMessage: msg => messages.push(msg),
    importScripts() { throw new Error('unexpected importScripts'); }
  });
  wCtx.self = wCtx;
  new vm.Script(bundle, { filename: 'test-worker.js' }).runInContext(wCtx);
  assert.equal(vm.runInContext('typeof workerModels.v64', wCtx), 'function');
  assert.equal(vm.runInContext('workerModels.v64 === getStonefishV64Move', wCtx), true);

  await vm.runInContext('runMatch({ jobId: "err-check", whiteModelKey: "bogusModel", blackModelKey: "v63" })', wCtx);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].jobId, 'err-check');
  assert.match(messages[0].error, /Unknown model: bogusModel/);
});
