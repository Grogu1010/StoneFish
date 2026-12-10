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
  return { move, ms: elapsed, depth: s.depth || 0, fullRootDepth: s.fullRootDepth ?? s.depth ?? 0, nodes: s.nodes || 0, evalHits: s.evalCacheHits || 0, evalMisses: s.evalCacheMisses || 0, ttEvalHits:s.ttEvalHits || 0, stats:s };
}

function playMatch({ id, opening: line, zeroSide: v64Side, mode, timeMs, depth, handicap, nodes }, source) {
  const v63Ctx = loadContext(source);
  const v64Ctx = loadContext(source);
  const game = opening(v63Ctx, line);

  const opts = mode === 'equal-time' || mode === 'handicap'
    ? { timeMs, referenceClock: false }
    : mode === 'equal-depth'
      ? { depth, timeMs: 10000, requireFullDepth: true, requireFullRootDepth: true, referenceClock: false }
      : mode === 'equal-nodes' ? { nodes } : undefined;
  const v64Opts = mode === 'handicap' ? { timeMs: timeMs / handicap } : opts;

  // Production matches must use the real engine entrypoints with no
  // time, depth, node, clock, or warm-up overrides. Include actual startup.
  if (mode !== 'default') {
    v63Ctx.getStonefishV63Move(vm.runInContext('new Chess()', v63Ctx), { depth: 5, timeMs: 500 });
    v64Ctx.getStonefishV64Move(vm.runInContext('new Chess()', v64Ctx), { depth: 5, timeMs: 500 });
  }
  // Both private timed engines keep their own warmed search state.
  // The public v6.2 reset does not reset v6.3's private engine, so clearing
  // only v6.4 here would bias the benchmark.

  let v64Ms = 0, v63Ms = 0, v64Nodes = 0, v63Nodes = 0, v64Depth = 0, v63Depth = 0, v64Moves = 0, v63Moves = 0;
  let plies = 0;
  const decisions={convergence:0,warmStarts:0,proofAttempts:0,proofConfirmed:0,boundedRegretExits:0,proofNodes:0,leaderProbes:0,rivalProbes:0,resumedRootMoves:0,budgetRetries:0,reviewBoundSkips:0,reviewExactCalls:0,recovered:0,fullRootDepth:0,verifiedRootDepth:0,ordinaryMoves:0,sharpMoves:0,checkedMoves:0};
  const times={v64:[],v63:[]};
  let v64EvalHits=0,v64EvalMisses=0,v63EvalHits=0,v63EvalMisses=0,v64TTEvalHits=0;

  while (plies < 360 && !game.game_over()) {
    const isV64 = game.side === v64Side;
    const res = isV64
      ? measure(game, g => mode === 'default' ? v64Ctx.getStonefishV64Move(g) : v64Ctx.getStonefishV64Move(g, v64Opts), () => v64Ctx.SF64_LAST_SEARCH)
      : measure(game, g => mode === 'default' ? v63Ctx.getStonefishV63Move(g) : v63Ctx.getStonefishV63Move(g, opts), () => v63Ctx.SF63_LAST_SEARCH);

    if (isV64) {
      times.v64.push(res.ms);
      const s=res.stats;
      if(res.nodes>1){decisions.ordinaryMoves++;decisions.sharpMoves+=Number(!!s.sharpContext);decisions.checkedMoves+=Number(!!s.rootInCheck);decisions.convergence+=Number(!!s.convergenceExit);decisions.warmStarts+=Number(s.startingDepth>1);decisions.proofAttempts+=s.allRivalAttempts||0;decisions.proofConfirmed+=s.allRivalConfirmed||0;decisions.boundedRegretExits+=s.boundedRegretExits||0;decisions.proofNodes+=s.allRivalNodes||0;decisions.leaderProbes+=s.leaderProbes||0;decisions.rivalProbes+=s.rivalProbes||0;decisions.resumedRootMoves+=s.resumedRootMoves||0;decisions.budgetRetries+=s.budgetRetries||0;decisions.reviewBoundSkips+=s.reviewBoundSkips||0;decisions.reviewExactCalls+=s.reviewExactCalls||0;decisions.recovered+=Number(s.recoveredDepth>0);decisions.fullRootDepth+=res.fullRootDepth;decisions.verifiedRootDepth+=s.verifiedRootDepth||0;}
      v64Ms += res.ms; v64Nodes += res.nodes; v64Depth += res.depth; v64Moves += 1; v64EvalHits+=res.evalHits; v64EvalMisses+=res.evalMisses; v64TTEvalHits+=res.ttEvalHits;
    } else {
      times.v63.push(res.ms);
      v63Ms += res.ms; v63Nodes += res.nodes; v63Depth += res.depth; v63Moves += 1; v63EvalHits+=res.evalHits; v63EvalMisses+=res.evalMisses;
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
    opening: line,
    v64Side,
    outcome,
    truncated: !game.game_over(),
    plies,
    v64Ms,
    v63Ms,
    v64Nodes,
    v63Nodes,
    v64Depth,
    v63Depth,
    v64Moves,
    v63Moves,
    v64EvalHits,v64EvalMisses,v63EvalHits,v63EvalMisses,v64TTEvalHits,
    decisions,times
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
  ctx.getStonefishV63Move(vm.runInContext('new Chess()', ctx), { depth: 7, nodes: 12000000, requireFullDepth: true });
  ctx.getStonefishV64Move(vm.runInContext('new Chess()', ctx), { depth: 7, nodes: 12000000, requireFullDepth: true });

  let v63TotalMs = 0, v64TotalMs = 0, v63TotalNodes = 0, v64TotalNodes = 0, completedPairs = 0;
  for (const fen of fens) {
    // Fixed-node mode resets the actual private engine in both versions.
    // A very high node ceiling makes the requested depth the real limit.
    const g3 = vm.runInContext(`new Chess(${JSON.stringify(fen)})`, ctx);
    const t3 = performance.now();
    ctx.getStonefishV63Move(g3, { depth, nodes: 12000000, requireFullDepth: true, requireFullRootDepth: true, referenceClock: false });
    const dt3 = performance.now() - t3;
    const n3 = ctx.SF63_LAST_SEARCH?.nodes || 0;

    const g4 = vm.runInContext(`new Chess(${JSON.stringify(fen)})`, ctx);
    const t4 = performance.now();
    ctx.getStonefishV64Move(g4, { depth, nodes: 12000000, requireFullDepth: true, requireFullRootDepth: true });
    const dt4 = performance.now() - t4;
    const n4 = ctx.SF64_LAST_SEARCH?.nodes || 0;

    const d3 = ctx.SF63_LAST_SEARCH?.fullRootDepth ?? ctx.SF63_LAST_SEARCH?.depth ?? 0;
    const d4 = ctx.SF64_LAST_SEARCH?.fullRootDepth ?? ctx.SF64_LAST_SEARCH?.depth ?? 0;
    const completed = d3 >= depth && d4 >= depth;
    if (completed) {
      completedPairs++;
      v63TotalMs += dt3;
      v64TotalMs += dt4;
      v63TotalNodes += n3;
      v64TotalNodes += n4;
    }
    console.log(JSON.stringify({
      type: 'fixed-depth-fen',
      fen,
      completed,
      v63FullRootDepth: d3,
      v64FullRootDepth: d4,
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
    completedPairs,
    v63Ms: Number(v63TotalMs.toFixed(2)),
    v64Ms: Number(v64TotalMs.toFixed(2)),
    speedup: completedPairs === fens.length ? Number((v63TotalMs / Math.max(0.001, v64TotalMs)).toFixed(3)) : null,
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
  let count = 24;
  let handicap = 3;
  let nodes = 200000;
  let skipSpeed = false;
  let shard = null;
  const ids = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--mode') mode = args[++i];
    else if (args[i] === '--time') timeMs = Number(args[++i]);
    else if (args[i] === '--depth') depth = Number(args[++i]);
    else if (args[i] === '--count') count = Number(args[++i]);
    else if (args[i] === '--handicap') handicap = Number(args[++i]);
    else if (args[i] === '--nodes') nodes = Number(args[++i]);
    else if (args[i] === '--skip-speed') skipSpeed = true;
    else if (args[i] === '--shard') shard = args[++i].split('/').map(Number);
    else if (!Number.isNaN(Number(args[i]))) ids.push(Number(args[i]));
  }

  const source = readBundle();
  assert.ok(['default', 'equal-time', 'equal-depth', 'fixed-depth-speed', 'handicap', 'equal-nodes'].includes(mode), 'Unknown mode');
  assert.ok(Number.isFinite(timeMs) && timeMs > 0 && Number.isFinite(handicap) && handicap >= 1, 'Invalid time or handicap');
  assert.ok(Number.isInteger(nodes) && nodes>=256 && nodes<=12000000,'Invalid fixed node budget');
  if ((mode !== 'default' && !skipSpeed) || mode === 'fixed-depth-speed') runFixedDepthSpeedProbe(source);
  if (mode === 'fixed-depth-speed') return;

  // Sample across the whole 100-game opening book, not just its first family.
  // Every selected opening is played with both engines as White and Black.
  const pairs = [];
  const byOpening = new Map();
  for (const game of games) {
    if (!byOpening.has(game.opening)) {
      const pair = [];
      byOpening.set(game.opening, pair);
      pairs.push(pair);
    }
    byOpening.get(game.opening).push(game);
  }
  assert.ok(pairs.every(p => p.length === 2 && p[0].zeroSide === -p[1].zeroSide), 'Opening book must contain color pairs');
  if (!ids.length) assert.ok(Number.isInteger(count) && count >= 2 && count <= games.length && count % 2 === 0, 'Select an even game count within the opening book');
  const pairCount = count / 2;
  let suite = ids.length
    ? games.filter(g => ids.includes(g.id))
    : Array.from({length: pairCount}, (_, i) => pairs[Math.floor((i + 0.5) * pairs.length / pairCount)]).flat();
  if (shard) {
    const [index,total] = shard;
    assert.ok(!ids.length && Number.isInteger(index) && Number.isInteger(total) && index>=0 && index<total && total<=pairCount, 'Invalid pair shard');
    suite = suite.filter((_,i)=>Math.floor(i/2)%total===index);
  }
  assert.ok(suite.length > 0, 'No games selected');
  console.log(JSON.stringify({type:'suite', mode, timeMs:mode==='equal-time'||mode==='handicap'?timeMs:null, handicap:mode==='handicap'?handicap:null, nodes:mode==='equal-nodes'?nodes:null, games:suite.length, ids:suite.map(g=>g.id), distinctOpenings:new Set(suite.map(g=>g.opening)).size}));

  const workers = Math.min(suite.length, Number(process.env.STONEFISH_WORKERS ?? 1));
  assert.ok(Number.isInteger(workers) && workers > 0, 'Invalid worker count');
  const results = [];
  let next = 0;

  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { source, mode, timeMs, depth, handicap, nodes } });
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

  console.log(JSON.stringify(summarize(results, mode, handicap, nodes)));
}

function summarize(results, mode = 'default', handicap = null, nodes = null) {
  const counts = { win: 0, draw: 0, loss: 0 };
  let v64Ms = 0, v63Ms = 0, v64Nodes = 0, v63Nodes = 0, v64Depth = 0, v63Depth = 0, v64Moves = 0, v63Moves = 0;
  for (const r of results) {
    counts[r.outcome] += 1;
    v64Ms += r.v64Ms; v63Ms += r.v63Ms;
    v64Nodes += r.v64Nodes; v63Nodes += r.v63Nodes;
    v64Depth += r.v64Depth; v63Depth += r.v63Depth;
    v64Moves += r.v64Moves; v63Moves += r.v63Moves;
  }

  const evalRate = prefix => {const hits=results.reduce((s,r)=>s+r[prefix+'EvalHits'],0);const misses=results.reduce((s,r)=>s+r[prefix+'EvalMisses'],0);return {hits,misses,hitPct:Number((100*hits/Math.max(1,hits+misses)).toFixed(2))};};
  const matchPoints = counts.win + counts.draw * 0.5;
  const pairedScores = new Map();
  for (const r of results) {
    const scores = pairedScores.get(r.opening) || [];
    scores.push(r.outcome === 'win' ? 1 : r.outcome === 'draw' ? 0.5 : 0);
    pairedScores.set(r.opening, scores);
  }
  const pairMeans = [...pairedScores.values()].filter(p=>p.length===2).map(p=>(p[0]+p[1])/2);
  const completePairs = pairMeans.length;
  const mean = matchPoints / results.length;
  const se = completePairs > 1 && completePairs * 2 === results.length ? Math.sqrt(pairMeans.reduce((s,p)=>s+(p-mean)**2,0)/(completePairs*(completePairs-1))) : null;
  const interval = se === null ? null : [Math.max(0,mean-2.2*se),Math.min(1,mean+2.2*se)].map(x=>Number((x*100).toFixed(1)));
  const allTimes = side => results.flatMap(r=>r.times?.[side]||[]).sort((a,b)=>a-b);
  const pct = (arr,p) => arr.length ? Number(arr[Math.min(arr.length-1,Math.floor(p*(arr.length-1)))].toFixed(2)) : null;
  const t4=allTimes('v64'),t3=allTimes('v63');
  const gameSpeedRatios=results.filter(r=>r.v64Moves>0&&r.v63Moves>0&&r.v64Ms>0).map(r=>(r.v63Ms/r.v63Moves)/(r.v64Ms/r.v64Moves)).sort((a,b)=>a-b);
  const decisions={};for(const r of results)for(const [k,v] of Object.entries(r.decisions||{}))decisions[k]=(decisions[k]||0)+v;
  const v64AvgMs = v64Ms / Math.max(1, v64Moves);
  const v63AvgMs = v63Ms / Math.max(1, v63Moves);
  return {
    type: 'summary',
    mode,
    games: results.length,
    completePairs,
    approximatePaired95PctInterval: interval,
    ...counts,
    matchPoints,
    truncatedGames: results.filter(r => r.truncated).length,
    timeHandicap: mode === 'handicap' ? handicap : null,
    nodeBudget: mode==='equal-nodes'?nodes:null,
    v64EvalCache: evalRate('v64'),
    v64TTEvalHits: results.reduce((s,r)=>s+r.v64TTEvalHits,0),
    v63EvalCache: evalRate('v63'),
    pointRatio: matchPoints < results.length ? Number((matchPoints / (results.length - matchPoints)).toFixed(3)) : null,
    scorePct: Number(((matchPoints / Math.max(1, results.length)) * 100).toFixed(1)),
    decisions,
    medianGameSpeedRatio:pct(gameSpeedRatios,0.5),
    v64MedianMs:pct(t4,0.5),v63MedianMs:pct(t3,0.5),
    v64P90Ms:pct(t4,0.9),v63P90Ms:pct(t3,0.9),
    v64AvgMs: Number(v64AvgMs.toFixed(2)),
    v63AvgMs: Number(v63AvgMs.toFixed(2)),
    speedup: Number((v63AvgMs / Math.max(0.001, v64AvgMs)).toFixed(3)),
    v64AvgDepth: Number((v64Depth / Math.max(1, v64Moves)).toFixed(2)),
    v63AvgDepth: Number((v63Depth / Math.max(1, v63Moves)).toFixed(2)),
    v64Nps: Math.round((v64Nodes / Math.max(1, v64Ms)) * 1000),
    v63Nps: Math.round((v63Nodes / Math.max(1, v63Ms)) * 1000)
  };
}

module.exports = { summarize };

if (isMainThread && require.main === module) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
} else if (!isMainThread) {
  parentPort.on('message', game => {
    parentPort.postMessage(playMatch({ ...game, mode: workerData.mode, timeMs: workerData.timeMs, depth: workerData.depth, handicap: workerData.handicap, nodes: workerData.nodes }, workerData.source));
  });
}
