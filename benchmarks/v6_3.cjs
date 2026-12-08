'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { games } = require('./v6_2_zero_100.cjs');

const root = path.resolve(__dirname, '..');
const baselineRef = 'af4b538e1f39ef6bbb8cbe79cfc60e35956aa4f2';
const common = ['StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js', 'ARMX/ARMX_1_5.js', 'models/v6_2.js', 'models/v6_2_zero.js'];

function readSource(files, ref) {
  return files.map(file => ref
      ? execFileSync('git', ['show', ref + ':' + file], { cwd: root, encoding: 'utf8' })
      : fs.readFileSync(path.join(root, file), 'utf8')).join('\n\n');
}

function load(source) {
  const context = vm.createContext({ performance, console });
  vm.runInContext(source, context, { filename: 'stonefish-benchmark-bundle.js' });
  return context;
}

function opening(context, line) {
  const game = vm.runInContext('new Chess()', context);
  for (const move of line.split(' ')) {
    assert.ok(game.move({ from: move.slice(0, 2), to: move.slice(2) }));
  }
  return game;
}

function measure(game, getMove, stats) {
  const fen = game.fen();
  const start = performance.now();
  const move = getMove(game);
  const elapsed = performance.now() - start;
  assert.equal(game.fen(), fen, 'search mutated the position');
  assert.ok(move && game.fastMoves().some(raw => game._alg(raw.from) === move.from
    && game._alg(raw.to) === move.to
    && (raw.promotion ? game._typeChar(raw.promotion) : undefined) === move.promotion));
  return { move, ms: elapsed, depth: stats()?.depth || 0, nodes: stats()?.nodes || 0 };
}

function zero(engine, game) {
  return measure(game, engine.getStonefishV62ZeroMove, () => engine.SF62_ZERO_LAST_SEARCH);
}

function v63(engine, game, options) {
  return measure(game, g => engine.getStonefishV63Move(g, options), () => engine.SF63_LAST_SEARCH);
}

function playMatch({ id, opening: line, zeroSide: candidateSide }, sources) {
  const baseline = load(sources.baseline);
  const candidate = load(sources.candidate);
  const reference = load(sources.baseline);
  const game = opening(baseline, line);
  const live = { candidateMs: 0, baselineMs: 0, candidatePly: 0, baselinePly: 0 };
  const paired = { candidateMs: 0, baselineMs: 0, positions: 0, plyShortfalls: 0, plyOvershoots: 0 };
  const trace = [];
  let plies = 0;
  while (plies < 500 && !game.game_over()) {
    const isCandidate = game.side === candidateSide;
    let result;
    if (isCandidate) {
      // The reference supplies only its completed ply. v6.3 independently
      // searches the same position and plays the move it actually timed.
      const previous = zero(reference, game);
      result = v63(candidate, game, { depth: previous.depth, timeMs: 10000 });
      paired.positions++;
      paired.baselineMs += previous.ms;
      paired.candidateMs += result.ms;
      paired.plyShortfalls += Number(result.depth < previous.depth);
      paired.plyOvershoots += Number(result.depth > previous.depth);
    } else {
      result = zero(baseline, game);
    }
    live[isCandidate ? 'candidateMs' : 'baselineMs'] += result.ms;
    live[isCandidate ? 'candidatePly' : 'baselinePly'] += result.depth;

    const search = isCandidate ? candidate.SF63_LAST_SEARCH : baseline.SF62_ZERO_LAST_SEARCH;
    trace.push({
      move: result.move.from + result.move.to + (result.move.promotion || ''),
      ply: result.depth,
      score: search?.score ?? null,
      scoreFloor: search?.scoreFloor ?? null
    });
    assert.ok(game.move(result.move));
    plies++;
    if (plies % 20 === 0) parentPort.postMessage({ type: 'progress', id, plies });
  }
  const outcome = game.in_checkmate() ? (game.side === candidateSide ? 'loss' : 'win')
    : game.in_draw() ? 'draw' : 'unfinished';
  return { type: 'game', id, outcome, plies, ...live, paired, trace };
}

async function run() {
  const ids = process.argv.slice(2).map(Number);
  const suite = games.filter(game => !ids.length || ids.includes(game.id));
  assert.ok(suite.length && (!ids.length || ids.length === suite.length), 'Invalid or duplicate game IDs');
  const sources = {
    baseline: readSource(common, baselineRef),
    candidate: readSource([...common, 'ARMX/ARMX_1_5_Ultra.js', 'models/v6_3.js'])
  };
  const sourceHash = createHash('sha256').update(sources.candidate).digest('hex');
  const workers = Math.min(suite.length, Number(process.env.STONEFISH_WORKERS ?? Math.min(8, os.availableParallelism())));
  assert.ok(Number.isInteger(workers) && workers >= 1);
  console.log(JSON.stringify({ type: 'start', baselineRef, sourceHash, games: suite.length, workers }));
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: sources });
    function startNext() {
      if (next < suite.length) worker.postMessage(suite[next++]);
      else worker.terminate().then(resolve, reject);
    }
    worker.on('error', reject);
    worker.on('message', message => {
      console.log(JSON.stringify(message));
      if (message.type === 'game') {
        results.push(message);
        startNext();
      }
    });
    startNext();
  })));
  summarize(results, sourceHash);
}

function summarize(results, sourceHash) {
  const seen = new Set(results.map(result => result.id));
  assert.equal(seen.size, results.length, 'Duplicate game IDs');
  const counts = { win: 0, draw: 0, loss: 0, unfinished: 0 };
  const totals = { candidateMs: 0, baselineMs: 0, positions: 0, plyShortfalls: 0, plyOvershoots: 0 };
  let gameSpeedups = 0;
  let liveCandidateMs = 0;
  let liveBaselineMs = 0;
  for (const result of results) {
    counts[result.outcome]++;
    for (const key of Object.keys(totals)) totals[key] += result.paired[key];
    gameSpeedups += result.paired.baselineMs / result.paired.candidateMs;
    liveCandidateMs += result.candidateMs;
    liveBaselineMs += result.baselineMs;
  }
  const speedup = totals.baselineMs / totals.candidateMs;
  const matchPoints = counts.win + counts.draw / 2;
  const qualified = results.length === 100 && counts.unfinished === 0 && matchPoints >= 50
    && totals.plyShortfalls === 0 && totals.plyOvershoots === 0 && speedup >= 20;
  console.log(JSON.stringify({
    type: 'summary', baselineRef, sourceHash, games: results.length, ...counts, matchPoints, ...totals, speedup,
    meanGameSpeedup: gameSpeedups / results.length, liveSpeedup: liveBaselineMs / liveCandidateMs, qualified
  }));
  if (results.length === 100 && !qualified) process.exitCode = 1;
}

function combine(files) {
  const results = [];
  let sourceHash;
  for (const file of files) {
    const records = fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const start = records[0];
    assert.equal(start.type, 'start');
    assert.equal(start.baselineRef, baselineRef);
    sourceHash ??= start.sourceHash;
    assert.equal(start.sourceHash, sourceHash, 'Different candidate builds');
    const completed = records.filter(record => record.type === 'game');
    assert.ok(completed.every(record => Number.isInteger(record.paired.plyOvershoots)),
      'Benchmark records must include both directions of ply mismatch');
    results.push(...completed);
  }
  assert.equal(results.length, games.length, 'Expected all 100 games');
  summarize(results, sourceHash);
}

if (isMainThread) {
  Promise.resolve().then(() => process.argv[2] === '--combine'
    ? combine(process.argv.slice(3)) : run()).catch(error => {
    console.error(error);
    process.exit(1);
  });
} else {
  parentPort.on('message', game => parentPort.postMessage(playMatch(game, workerData)));
}
