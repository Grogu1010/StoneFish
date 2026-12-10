'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { games } = require('./v6_2_zero_100.cjs');

const root = path.resolve(__dirname, '..');
const commonFiles = [
  'StonefishChess.js',
  'ARMX/ARMX-preview.js',
  'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js',
  'ARMX/ARMX_1_5_Ultra.js',
  'models/v6_2.js',
  'models/v6_2_zero.js',
  'models/v6_3.js',
  'models/v6_4.js'
];

function readBundle() {
  return commonFiles.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n\n');
}

function loadContext(source) {
  const context = vm.createContext({ performance, console });
  vm.runInContext(source, context, { filename: 'stonefish-v64-benchmark.js' });
  return context;
}

function opening(context, line) {
  const game = vm.runInContext('new Chess()', context);
  for (const move of line.split(' ')) {
    assert.ok(game.move({ from: move.slice(0, 2), to: move.slice(2) }));
  }
  game.armxObservationStartPly = game.historyStack.length;
  return game;
}

function measure(game, getMove, stats) {
  const fen = game.fen();
  const start = performance.now();
  const move = getMove(game);
  const elapsed = performance.now() - start;
  assert.equal(game.fen(), fen, 'search mutated the position');
  assert.ok(move && game.fastMoves().some(raw =>
    game._alg(raw.from) === move.from
    && game._alg(raw.to) === move.to
    && (raw.promotion ? game._typeChar(raw.promotion) : undefined) === move.promotion
  ), `Illegal move returned: ${JSON.stringify(move)}`);
  const s = stats() || {};
  return { move, ms: elapsed, depth: s.depth || 0, nodes: s.nodes || 0 };
}

function playMatch({ id, opening: line, zeroSide: v64Side, mode, timeMs, depth }, source) {
  const v63Ctx = loadContext(source);
  const v64Ctx = loadContext(source);
  const game = opening(v63Ctx, line);

  const opts = mode === 'equal-time'
    ? { timeMs }
    : mode === 'equal-depth'
      ? { depth, timeMs: 10000, requireFullDepth: true }
      : undefined;

  // Warm up both WASM JITs once before timing
  v63Ctx.getStonefishV63Move(vm.runInContext('new Chess()', v63Ctx), { depth: 5, timeMs: 500 });
  v64Ctx.getStonefishV64Move(vm.runInContext('new Chess()', v64Ctx), { depth: 5, timeMs: 500 });
  v63Ctx.stonefishV62ResetSearch?.();
  v64Ctx.stonefishV64ResetSearch?.();

  let v64Ms = 0, v63Ms = 0, v64Nodes = 0, v63Nodes = 0, v64Depth = 0, v63Depth = 0, v64Moves = 0, v63Moves = 0;
  let plies = 0;

  while (plies < 360 && !game.game_over()) {
    const isV64 = game.side === v64Side;
    const res = isV64
      ? measure(game, g => v64Ctx.getStonefishV64Move(g, opts), () => v64Ctx.SF64_LAST_SEARCH)
      : measure(game, g => v63Ctx.getStonefishV63Move(g, opts), () => v63Ctx.SF63_LAST_SEARCH);

    if (isV64) {
      v64Ms += res.ms; v64Nodes += res.nodes; v64Depth += res.depth; v64Moves += 1;
    } else {
      v63Ms += res.ms; v63Nodes += res.nodes; v63Depth += res.depth; v63Moves += 1;
    }
    assert.ok(game.move(res.move));
    plies += 1;
  }

  const outcome = game.in_checkmate()
    ? (game.side === v64Side ? 'loss' : 'win')
    : 'draw';

  return {
    type: 'game',
    id,
    outcome,
    plies,
    v64Ms,
    v63Ms,
    v64Nodes,
    v63Nodes,
    v64Depth,
    v63Depth,
    v64Moves,
    v63Moves
  };
}

function runFixedDepthSpeedProbe(source) {
  const ctx = loadContext(source);
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1 w kq - 2 6',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    '4k3/5pp1/8/3R4/8/4K3/5PP1/3r4 w - - 0 1',
    '8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1'
  ];
  const depth = 10;

  // Warmup
  ctx.getStonefishV63Move(vm.runInContext('new Chess()', ctx), { depth: 7, timeMs: 2000, requireFullDepth: true });
  ctx.getStonefishV64Move(vm.runInContext('new Chess()', ctx), { depth: 7, timeMs: 2000, requireFullDepth: true });

  let v63TotalMs = 0, v64TotalMs = 0, v63TotalNodes = 0, v64TotalNodes = 0;
  for (const fen of fens) {
    ctx.stonefishV62ResetSearch?.();
    ctx.stonefishV64ResetSearch?.();
    const g3 = vm.runInContext(`new Chess(${JSON.stringify(fen)})`, ctx);
    const t3 = performance.now();
    ctx.getStonefishV63Move(g3, { depth, timeMs: 10000, requireFullDepth: true });
    const dt3 = performance.now() - t3;
    const n3 = ctx.SF63_LAST_SEARCH?.nodes || 0;

    const g4 = vm.runInContext(`new Chess(${JSON.stringify(fen)})`, ctx);
    const t4 = performance.now();
    ctx.getStonefishV64Move(g4, { depth, timeMs: 10000, requireFullDepth: true });
    const dt4 = performance.now() - t4;
    const n4 = ctx.SF64_LAST_SEARCH?.nodes || 0;

    v63TotalMs += dt3;
    v64TotalMs += dt4;
    v63TotalNodes += n3;
    v64TotalNodes += n4;
    console.log(JSON.stringify({
      type: 'fixed-depth-fen',
      fen,
      v63Ms: Number(dt3.toFixed(2)),
      v64Ms: Number(dt4.toFixed(2)),
      v63Nodes: n3,
      v64Nodes: n4,
      v63Nps: Math.round((n3 / Math.max(0.001, dt3)) * 1000),
      v64Nps: Math.round((n4 / Math.max(0.001, dt4)) * 1000)
    }));
  }

  console.log(JSON.stringify({
    type: 'fixed-depth-speed',
    depth,
    positions: fens.length,
    v63Ms: Number(v63TotalMs.toFixed(2)),
    v64Ms: Number(v64TotalMs.toFixed(2)),
    speedup: Number((v63TotalMs / Math.max(0.001, v64TotalMs)).toFixed(3)),
    v63Nodes: v63TotalNodes,
    v64Nodes: v64TotalNodes,
    nodeRatio: Number((v63TotalNodes / Math.max(1, v64TotalNodes)).toFixed(3))
  }));
}

async function run() {
  const args = process.argv.slice(2);
  let mode = 'default';
  let timeMs = 300;
  let depth = 9;
  let count = 16;
  const ids = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--mode') mode = args[++i];
    else if (args[i] === '--time') timeMs = Number(args[++i]);
    else if (args[i] === '--depth') depth = Number(args[++i]);
    else if (args[i] === '--count') count = Number(args[++i]);
    else if (!Number.isNaN(Number(args[i]))) ids.push(Number(args[i]));
  }

  const source = readBundle();
  runFixedDepthSpeedProbe(source);
  if (mode === 'fixed-depth-speed') return;

  const suite = ids.length
    ? games.filter(g => ids.includes(g.id))
    : games.slice(0, count);

  const workers = Math.min(suite.length, Number(process.env.STONEFISH_WORKERS ?? Math.min(4, os.availableParallelism())));
  const results = [];
  let next = 0;

  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { source, mode, timeMs, depth } });
    function startNext() {
      if (next < suite.length) worker.postMessage(suite[next++]);
      else worker.terminate().then(resolve, reject);
    }
    worker.on('error', reject);
    worker.on('message', message => {
      if (message.type === 'game') {
        console.log(JSON.stringify(message));
        results.push(message);
        startNext();
      }
    });
    startNext();
  })));

  const counts = { win: 0, draw: 0, loss: 0 };
  let v64Ms = 0, v63Ms = 0, v64Nodes = 0, v63Nodes = 0, v64Depth = 0, v63Depth = 0, v64Moves = 0, v63Moves = 0;
  for (const r of results) {
    counts[r.outcome] += 1;
    v64Ms += r.v64Ms; v63Ms += r.v63Ms;
    v64Nodes += r.v64Nodes; v63Nodes += r.v63Nodes;
    v64Depth += r.v64Depth; v63Depth += r.v63Depth;
    v64Moves += r.v64Moves; v63Moves += r.v63Moves;
  }

  const matchPoints = counts.win + counts.draw * 0.5;
  const v64AvgMs = v64Ms / Math.max(1, v64Moves);
  const v63AvgMs = v63Ms / Math.max(1, v63Moves);
  console.log(JSON.stringify({
    type: 'summary',
    mode,
    games: results.length,
    ...counts,
    matchPoints,
    scorePct: Number(((matchPoints / Math.max(1, results.length)) * 100).toFixed(1)),
    v64AvgMs: Number(v64AvgMs.toFixed(2)),
    v63AvgMs: Number(v63AvgMs.toFixed(2)),
    speedup: Number((v63AvgMs / Math.max(0.001, v64AvgMs)).toFixed(3)),
    v64AvgDepth: Number((v64Depth / Math.max(1, v64Moves)).toFixed(2)),
    v63AvgDepth: Number((v63Depth / Math.max(1, v63Moves)).toFixed(2)),
    v64Nps: Math.round((v64Nodes / Math.max(1, v64Ms)) * 1000),
    v63Nps: Math.round((v63Nodes / Math.max(1, v63Ms)) * 1000)
  }));
}

if (isMainThread) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
} else {
  parentPort.on('message', game => {
    parentPort.postMessage(playMatch({ ...game, mode: workerData.mode, timeMs: workerData.timeMs, depth: workerData.depth }, workerData.source));
  });
}
