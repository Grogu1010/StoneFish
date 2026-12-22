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
  'models/v6_6.js',
  'models/v6_7.js'
];

function readBundle() {
  return commonFiles.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n\n');
}

function loadContext(source) {
  const context = vm.createContext({ performance, console });
  vm.runInContext(source, context, { filename: 'stonefish-v67-benchmark.js' });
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
  return {
    move,
    ms: elapsed,
    depth: s.depth || 0,
    fullRootDepth: s.fullRootDepth ?? s.depth ?? 0,
    nodes: s.nodes || 0,
    evalHits: s.evalCacheHits || 0,
    evalMisses: s.evalCacheMisses || 0,
    ttEvalHits: s.ttEvalHits || 0,
    stats: s
  };
}

function playMatch({ id, opening: line, zeroSide: v67Side, mode, timeMs, depth, nodes }, source) {
  const v66Ctx = loadContext(source);
  const v67Ctx = loadContext(source);
  const game = opening(v66Ctx, line);

  const opts = mode === 'equal-time'
    ? { timeMs }
    : mode === 'equal-depth'
      ? { depth, timeMs: 10000, requireFullDepth: true, requireFullRootDepth: true }
      : mode === 'equal-nodes'
        ? { nodes }
        : undefined;

  if (mode !== 'default') {
    v66Ctx.getStonefishV66Move(vm.runInContext('new Chess()', v66Ctx), { depth: 5, timeMs: 500 });
    v67Ctx.getStonefishV67Move(vm.runInContext('new Chess()', v67Ctx), { depth: 5, timeMs: 500 });
  }

  let v67Ms = 0, v66Ms = 0, v67Nodes = 0, v66Nodes = 0;
  let v67Depth = 0, v66Depth = 0, v67Moves = 0, v66Moves = 0;
  let plies = 0;
  const decisions = {
    convergence: 0,
    warmStarts: 0,
    recovered: 0,
    escape: 0,
    fullRootDepth: 0,
    ordinaryMoves: 0,
    sharpMoves: 0,
    checkedMoves: 0
  };
  const times = { v67: [], v66: [] };
  let v67EvalHits = 0, v67EvalMisses = 0, v66EvalHits = 0, v66EvalMisses = 0, v67TTEvalHits = 0;

  while (plies < 360 && !game.game_over()) {
    const isV67 = game.side === v67Side;
    const res = isV67
      ? measure(game, g => mode === 'default' ? v67Ctx.getStonefishV67Move(g) : v67Ctx.getStonefishV67Move(g, opts), () => v67Ctx.SF67_LAST_SEARCH)
      : measure(game, g => mode === 'default' ? v66Ctx.getStonefishV66Move(g) : v66Ctx.getStonefishV66Move(g, opts), () => v66Ctx.SF66_LAST_SEARCH);

    if (isV67) {
      times.v67.push(res.ms);
      const s = res.stats;
      if (res.nodes > 1) {
        decisions.ordinaryMoves += 1;
        decisions.sharpMoves += Number(!!s.sharpContext);
        decisions.checkedMoves += Number(!!s.rootInCheck);
        decisions.convergence += Number(!!s.convergenceExit);
        decisions.warmStarts += Number((s.startingDepth || 1) > 1);
        decisions.recovered += Number((s.recoveredDepth || 0) > 0);
        decisions.escape += Number(!!s.escape);
        decisions.fullRootDepth += res.fullRootDepth;
      }
      v67Ms += res.ms; v67Nodes += res.nodes; v67Depth += res.depth; v67Moves += 1;
      v67EvalHits += res.evalHits; v67EvalMisses += res.evalMisses; v67TTEvalHits += res.ttEvalHits;
    } else {
      times.v66.push(res.ms);
      v66Ms += res.ms; v66Nodes += res.nodes; v66Depth += res.depth; v66Moves += 1;
      v66EvalHits += res.evalHits; v66EvalMisses += res.evalMisses;
    }
    assert.ok(game.move(res.move));
    plies += 1;
  }

  const outcome = game.in_checkmate()
    ? (game.side === v67Side ? 'loss' : 'win')
    : 'draw';

  return {
    type: 'game',
    id,
    opening: line,
    v67Side,
    outcome,
    truncated: !game.game_over(),
    plies,
    v67Ms: Number(v67Ms.toFixed(1)),
    v66Ms: Number(v66Ms.toFixed(1)),
    v67Nodes,
    v66Nodes,
    v67Depth,
    v66Depth,
    v67Moves,
    v66Moves,
    v67EvalHits, v67EvalMisses, v66EvalHits, v66EvalMisses, v67TTEvalHits,
    decisions,
    times
  };
}

function summarize(results, mode = 'default', nodes = null) {
  const counts = { win: 0, draw: 0, loss: 0 };
  let v67Ms = 0, v66Ms = 0, v67Nodes = 0, v66Nodes = 0;
  let v67Depth = 0, v66Depth = 0, v67Moves = 0, v66Moves = 0;
  for (const r of results) {
    counts[r.outcome] += 1;
    v67Ms += r.v67Ms; v66Ms += r.v66Ms;
    v67Nodes += r.v67Nodes; v66Nodes += r.v66Nodes;
    v67Depth += r.v67Depth; v66Depth += r.v66Depth;
    v67Moves += r.v67Moves; v66Moves += r.v66Moves;
  }

  const evalRate = prefix => {
    const hits = results.reduce((s, r) => s + r[prefix + 'EvalHits'], 0);
    const misses = results.reduce((s, r) => s + r[prefix + 'EvalMisses'], 0);
    return { hits, misses, hitPct: Number((100 * hits / Math.max(1, hits + misses)).toFixed(2)) };
  };
  const matchPoints = counts.win + counts.draw * 0.5;
  const pairedScores = new Map();
  for (const r of results) {
    const scores = pairedScores.get(r.opening) || [];
    scores.push(r.outcome === 'win' ? 1 : r.outcome === 'draw' ? 0.5 : 0);
    pairedScores.set(r.opening, scores);
  }
  const pairMeans = [...pairedScores.values()].filter(p => p.length === 2).map(p => (p[0] + p[1]) / 2);
  const completePairs = pairMeans.length;
  const mean = matchPoints / results.length;
  const se = completePairs > 1 && completePairs * 2 === results.length
    ? Math.sqrt(pairMeans.reduce((s, p) => s + (p - mean) ** 2, 0) / (completePairs * (completePairs - 1)))
    : null;
  const interval = se === null ? null : [Math.max(0, mean - 2.2 * se), Math.min(1, mean + 2.2 * se)].map(x => Number((x * 100).toFixed(1)));
  const allTimes = side => results.flatMap(r => r.times?.[side] || []).sort((a, b) => a - b);
  const pct = (arr, p) => arr.length ? Number(arr[Math.min(arr.length - 1, Math.floor(p * (arr.length - 1)))].toFixed(2)) : null;
  const t7 = allTimes('v67');
  const t6 = allTimes('v66');
  const gameSpeedRatios = results.filter(r => r.v67Moves > 0 && r.v66Moves > 0 && r.v67Ms > 0)
    .map(r => (r.v66Ms / r.v66Moves) / (r.v67Ms / r.v67Moves))
    .sort((a, b) => a - b);
  const decisions = {};
  for (const r of results) for (const [k, v] of Object.entries(r.decisions || {})) decisions[k] = (decisions[k] || 0) + v;
  const v67AvgMs = v67Ms / Math.max(1, v67Moves);
  const v66AvgMs = v66Ms / Math.max(1, v66Moves);
  return {
    type: 'summary',
    mode,
    games: results.length,
    completePairs,
    approximatePaired95PctInterval: interval,
    ...counts,
    matchPoints,
    truncatedGames: results.filter(r => r.truncated).length,
    nodeBudget: mode === 'equal-nodes' ? nodes : null,
    v67EvalCache: evalRate('v67'),
    v67TTEvalHits: results.reduce((s, r) => s + r.v67TTEvalHits, 0),
    v66EvalCache: evalRate('v66'),
    scorePct: Number(((matchPoints / Math.max(1, results.length)) * 100).toFixed(1)),
    decisions,
    medianGameSpeedRatio: pct(gameSpeedRatios, 0.5),
    v67MedianMs: pct(t7, 0.5), v66MedianMs: pct(t6, 0.5),
    v67P90Ms: pct(t7, 0.9), v66P90Ms: pct(t6, 0.9),
    v67AvgMs: Number(v67AvgMs.toFixed(2)),
    v66AvgMs: Number(v66AvgMs.toFixed(2)),
    speedup: Number((v66AvgMs / Math.max(0.001, v67AvgMs)).toFixed(3)),
    v67AvgDepth: Number((v67Depth / Math.max(1, v67Moves)).toFixed(2)),
    v66AvgDepth: Number((v66Depth / Math.max(1, v66Moves)).toFixed(2)),
    v67Nps: Math.round((v67Nodes / Math.max(1, v67Ms)) * 1000),
    v66Nps: Math.round((v66Nodes / Math.max(1, v66Ms)) * 1000)
  };
}

async function run() {
  const args = process.argv.slice(2);
  let mode = 'default';
  let timeMs = 300;
  let depth = 9;
  let count = 16;
  let nodes = 100000;
  let workers = Number(process.env.STONEFISH_WORKERS ?? Math.min(4, os.availableParallelism()));
  let outFile = null;
  let quietGames = false;
  let shard = null;
  let summarizeOnly = false;
  const summarizeFiles = [];
  const ids = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--mode') mode = args[++i];
    else if (args[i] === '--time') timeMs = Number(args[++i]);
    else if (args[i] === '--depth') depth = Number(args[++i]);
    else if (args[i] === '--count') count = Number(args[++i]);
    else if (args[i] === '--nodes') nodes = Number(args[++i]);
    else if (args[i] === '--workers') workers = Number(args[++i]);
    else if (args[i] === '--out') outFile = args[++i];
    else if (args[i] === '--shard') shard = args[++i].split('/').map(Number);
    else if (args[i] === '--summarize') summarizeOnly = true;
    else if (args[i] === '--quiet') quietGames = true;
    else if (summarizeOnly) summarizeFiles.push(args[i]);
    else if (!Number.isNaN(Number(args[i]))) ids.push(Number(args[i]));
  }

  if (summarizeOnly) {
    assert.ok(summarizeFiles.length > 0, 'Provide jsonl files after --summarize');
    const loaded = [];
    for (const file of summarizeFiles) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const row = JSON.parse(line);
        if (row && row.type === 'game') loaded.push(row);
      }
    }
    console.log(JSON.stringify(summarize(loaded, mode, nodes), null, 2));
    return;
  }

  const source = readBundle();
  assert.ok(['default', 'equal-time', 'equal-depth', 'equal-nodes'].includes(mode), 'Unknown mode');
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
  const pairCount = count / 2;
  let suite = ids.length
    ? games.filter(g => ids.includes(g.id))
    : Array.from({ length: pairCount }, (_, i) => pairs[Math.floor((i + 0.5) * pairs.length / pairCount)]).flat();
  if (shard) {
    const [index, total] = shard;
    assert.ok(!ids.length && Number.isInteger(index) && Number.isInteger(total) && index >= 0 && index < total && total <= pairCount, 'Invalid pair shard');
    suite = suite.filter((_, idx) => Math.floor(idx / 2) % total === index);
  }

  workers = Math.min(suite.length, Math.max(1, workers));
  if (outFile) fs.writeFileSync(outFile, '');
  console.log(JSON.stringify({ type: 'suite', mode, shard, games: suite.length, workers, distinctOpenings: new Set(suite.map(g => g.opening)).size }));

  const results = [];
  let next = 0;

  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { source, mode, timeMs, depth, nodes } });
    function startNext() {
      if (next < suite.length) worker.postMessage(suite[next++]);
      else worker.terminate().then(resolve, reject);
    }
    worker.on('error', reject);
    worker.on('message', message => {
      if (message.type === 'game') {
        if (!quietGames) {
          const compact = { ...message };
          delete compact.times;
          console.log(JSON.stringify(compact));
        }
        if (outFile) fs.appendFileSync(outFile, JSON.stringify(message) + '\n');
        results.push(message);
        startNext();
      }
    });
    startNext();
  })));

  const summary = summarize(results, mode, nodes);
  if (outFile) fs.appendFileSync(outFile, JSON.stringify(summary) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}

if (isMainThread && require.main === module) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
} else if (!isMainThread) {
  parentPort.on('message', game => {
    parentPort.postMessage(playMatch({ ...game, mode: workerData.mode, timeMs: workerData.timeMs, depth: workerData.depth, nodes: workerData.nodes }, workerData.source));
  });
}
