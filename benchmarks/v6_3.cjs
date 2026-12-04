'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { games } = require('./v6_2_zero_100.cjs');

const root = path.resolve(__dirname, '..');
const baselineRef = 'af4b538e1f39ef6bbb8cbe79cfc60e35956aa4f2';
const common = ['StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js', 'ARMX/ARMX_1_5.js', 'models/v6_2.js', 'models/v6_2_zero.js'];

function load(files, ref) {
  const context = vm.createContext({ performance, console });
  for (const file of files) {
    const source = ref
      ? execFileSync('git', ['show', ref + ':' + file], { cwd: root, encoding: 'utf8' })
      : fs.readFileSync(path.join(root, file), 'utf8');
    vm.runInContext(source, context, { filename: file });
  }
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

const mode = process.argv[2] || 'speed';
const checkRelease = process.env.STONEFISH_CHECK_RELEASE === '1';
const baseline = load(common, baselineRef);
const candidate = load([...common, 'models/v6_3.js']);
const zero = game => measure(game, baseline.getStonefishV62ZeroMove, () => baseline.SF62_ZERO_LAST_SEARCH);
const v63 = (game, options) => measure(game, g => candidate.getStonefishV63Move(g, options),
  () => candidate.SF63_LAST_SEARCH);

if (mode === 'speed') {
  const positions = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map(i => opening(baseline, games[i].opening));
  for (const fen of ['2r1r1k1/p4np1/1pp5/5p1p/P2PqN1P/4P3/5PP1/1QR1R1K1 b - - 4 27',
    '2r1r1k1/p4np1/1pp5/5p1p/P2P1N1P/4P3/5PP1/1R2R1K1 b - - 0 28',
    '8/4k3/7r/8/4P3/4K3/8/R7 b - - 0 1']) {
    positions.push(vm.runInContext('new Chess(' + JSON.stringify(fen) + ')', baseline));
  }
  let baselineMs = 0;
  let candidateMs = 0;
  let samePly = 0;
  for (const game of positions) {
    const { move: baselineMove, ...previous } = zero(game);
    const { move: candidateMove, ...current } = v63(game, { depth: previous.depth, timeMs: 10000 });
    baselineMs += previous.ms;
    candidateMs += current.ms;
    if (current.depth >= previous.depth) samePly++;
    console.log(JSON.stringify({ fen: game.fen(), previous, current, speedup: previous.ms / current.ms }));
  }
  const speedup = baselineMs / candidateMs;
  console.log(JSON.stringify({ baselineRef, positions: positions.length, samePly, baselineMs, candidateMs, speedup }));
  if (checkRelease && (samePly !== positions.length || speedup < 20)) process.exitCode = 1;
} else {
  const selected = process.argv.slice(3).map(Number);
  const pair = games.filter(game => !selected.length || selected.includes(game.id));
  const endgame = '8/4k3/7r/8/4P3/4K3/8/R7 b - - 0 1';
  const matches = mode === 'endgame'
    ? [1, -1].map(zeroSide => ({ id: zeroSide, zeroSide, fen: endgame }))
    : pair;
  const counts = { win: 0, draw: 0, loss: 0, unfinished: 0 };
  for (const { id, opening: line, zeroSide: candidateSide, fen } of matches) {
    const game = fen
      ? vm.runInContext('new Chess(' + JSON.stringify(fen) + ')', baseline)
      : opening(baseline, line);
    const total = { candidateMs: 0, baselineMs: 0, candidatePly: 0, baselinePly: 0 };
    const trace = [];
    let plies = 0;
    for (; plies < 500 && !game.game_over(); plies++) {
      const isCandidate = game.side === candidateSide;
      const result = isCandidate ? v63(game) : zero(game);
      total[isCandidate ? 'candidateMs' : 'baselineMs'] += result.ms;
      total[isCandidate ? 'candidatePly' : 'baselinePly'] += result.depth;
      const search = isCandidate ? candidate.SF63_LAST_SEARCH : baseline.SF62_ZERO_LAST_SEARCH;
      trace.push({
        engine: isCandidate ? 'v63' : 'zero',
        move: result.move.from + result.move.to + (result.move.promotion || ''),
        ply: result.depth,
        score: search?.score ?? null,
        scoreFloor: search?.scoreFloor ?? null
      });
      assert.ok(game.move(result.move));
    }
    const outcome = game.in_checkmate() ? (game.side === candidateSide ? 'loss' : 'win')
      : game.in_draw() ? 'draw' : 'unfinished';
    counts[outcome]++;
    console.log(JSON.stringify({ id, outcome, plies, ...total, ...(process.env.STONEFISH_TRACE ? { trace } : {}) }));
  }
  console.log(JSON.stringify({ baselineRef, games: matches.length, ...counts }));
  if (checkRelease && (matches.length < 100 || counts.unfinished || counts.win < counts.loss)) process.exitCode = 1;
}
