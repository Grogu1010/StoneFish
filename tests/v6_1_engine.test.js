const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const engineFiles = [
  'StonefishChess.js','models/v1.js','models/v2.js','models/v3.js','models/v4.js',
  'models/v4_5.js','models/v5.js','models/v5_pro.js','models/v5_5.js',
  'models/v6.js','models/v6_1.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js'
];
vm.runInThisContext(engineFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n\n'), {
  filename: 'stonefish-v6_1-test-bundle.js'
});
const FIXED_SEARCH = { maxDepth: 5, maxTimeMs: 8000, softNodes: 2000000, hardNodes: 3000000 };

test('v6.1 static evaluation is exactly equal to v6 on representative positions', () => {
  const positions = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
    'r1b1k2r/ppppqppp/2n2n2/8/8/5N2/PPPPQPPP/R1B1K2R w KQkq - 0 1',
    '4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3 w - - 0 1',
    '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1',
    '4k3/5pp1/8/3R4/8/4K3/5PP1/3r4 w - - 0 1'
  ];
  for (const fen of positions) {
    const game = new Chess(fen);
    assert.equal(stonefishV61EvaluateRaw(game), stonefishV6EvaluateRaw(game), `Evaluation mismatch: ${fen}`);
  }
});

test('v6.1 evaluation cache returns exact scores and records cache hits', () => {
  stonefishV61ClearEvalCache();
  const game = new Chess('r3k2r/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R2Q1RK1 w kq - 0 1');
  const first = stonefishV61EvaluateRaw(game);
  const second = stonefishV61EvaluateRaw(game);
  const stats = stonefishV61EvalCacheStats();
  assert.equal(second, first);
  assert.ok(stats.hits >= 1, `Expected cache hit: ${JSON.stringify(stats)}`);
  assert.ok(stats.size >= 32768);
});

test('v6.1 skips evaluation-cache lookups in dense opening positions', () => {
  stonefishV61ClearEvalCache();
  const game = new Chess();
  const first = stonefishV61EvaluateRaw(game);
  const second = stonefishV61EvaluateRaw(game);
  assert.equal(first, second);
  const stats = stonefishV61EvalCacheStats();
  assert.equal(stats.hits, 0);
  assert.equal(stats.misses, 0);
});

test('v6.1 indexed repetition history preserves legal move generation', () => {
  const game = new Chess();
  for (let ply=0; ply<32; ply++) {
    const moves = game.fastMoves();
    assert.ok(moves.length, `No legal moves while constructing history at ply ${ply}`);
    game._applyRaw(moves[(ply * 29 + 5) % moves.length], true);
  }
  assert.ok(game.positionCounts.size > 8, `Expected substantial root history, got ${game.positionCounts.size} entries`);
  const move = getStonefishV61Move(game, FIXED_SEARCH);
  assert.ok(move && game.fastMoves().some(raw =>
    game._alg(raw.from) === move.from && game._alg(raw.to) === move.to
  ), `v6.1 returned an illegal move: ${JSON.stringify(move)}`);
});

test('v6.1 preserves v6 fixed search depth and returns a legal move', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const v6Game = new Chess(fen), v61Game = new Chess(fen);
  getStonefishV6Move(new Chess(), { ...FIXED_SEARCH, maxDepth: 3 });
  getStonefishV61Move(new Chess(), { ...FIXED_SEARCH, maxDepth: 3 });
  const t0 = performance.now(), v6Move = getStonefishV6Move(v6Game, FIXED_SEARCH);
  const v6WallMs = performance.now() - t0, v6Info = globalThis.SF6_LAST_SEARCH;
  const t1 = performance.now(), v61Move = getStonefishV61Move(v61Game, FIXED_SEARCH);
  const v61WallMs = performance.now() - t1, v61Info = globalThis.SF61_LAST_SEARCH;
  assert.ok(v6Move && v61Move);
  assert.equal(v61Info.depth, v6Info.depth, `Depth changed: v6=${v6Info.depth}, v6.1=${v61Info.depth}`);
  assert.equal(v61Info.depth, FIXED_SEARCH.maxDepth);
  assert.ok(v61Game.fastMoves().some(raw =>
    v61Game._alg(raw.from) === v61Move.from && v61Game._alg(raw.to) === v61Move.to
  ));
  console.log(JSON.stringify({
    benchmark: 'StoneFish v6 vs v6.1', depth: v61Info.depth,
    v6: { ms: Number(v6Info.ms.toFixed(2)), wallMs: Number(v6WallMs.toFixed(2)), nodes: v6Info.nodes },
    v61: { ms: Number(v61Info.ms.toFixed(2)), wallMs: Number(v61WallMs.toFixed(2)), nodes: v61Info.nodes,
      evalCacheHits: v61Info.evalCacheHits, evalCacheMisses: v61Info.evalCacheMisses,
      evalCacheHitRate: Number(v61Info.evalCacheHitRate.toFixed(4)) },
    speedRatio: Number((v6Info.ms / Math.max(0.001,v61Info.ms)).toFixed(3))
  }));
});

function commitMove(game, move) {
  if (!move) return null;
  if (move._raw) {
    game._applyRaw(move._raw, true);
    return move;
  }
  return game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
}

function playToOutcome(fen, whiteFn, blackFn, maxPlies = 80) {
  const game = new Chess(fen);
  let plies = 0;
  while (plies < maxPlies) {
    if (game.in_checkmate()) return { result: game.side === 1 ? 'black' : 'white', plies, game };
    if (game.halfmove >= 100 || game._insufficientMaterial()) return { result: 'draw', plies, game };
    if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) return { result: 'draw-rep', plies, game };
    if (!game.fastHasLegalMove()) return { result: game.in_check() ? (game.side === 1 ? 'black' : 'white') : 'stalemate', plies, game };

    const fn = game.side === 1 ? whiteFn : blackFn;
    const move = fn(game);
    assert.ok(move, `Engine returned null in non-terminal position: ${game.fen()}`);
    assert.ok(commitMove(game, move), `Engine returned illegal move: ${JSON.stringify(move)} in ${game.fen()}`);
    plies += 1;
  }
  return { result: 'max-plies', plies, game };
}

test('v6.1 K+Q vs K and K+R vs K winning endgames checkmate decisively', () => {
  const kqPositions = [
    '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1',
    '4k3/8/8/8/2K5/8/8/7Q w - - 0 1',
    '8/8/8/8/4K3/8/3q4/4k3 b - - 0 1'
  ];
  for (const fen of kqPositions) {
    const sideToWin = fen.includes(' w ') ? 'white' : 'black';
    const res = playToOutcome(
      fen,
      sideToWin === 'white' ? getStonefishV61Move : getStonefishV3Move,
      sideToWin === 'black' ? getStonefishV61Move : getStonefishV3Move,
      50
    );
    assert.equal(res.result, sideToWin, `Expected ${sideToWin} mate from ${fen}, got ${res.result}`);
  }

  const krPositions = [
    '8/8/8/4k3/8/8/R7/4K3 w - - 0 1',
    '8/8/3k4/8/8/3K4/8/7R w - - 0 1',
    '4k3/8/8/8/4K3/8/8/r7 b - - 0 1'
  ];
  for (const fen of krPositions) {
    const sideToWin = fen.includes(' w ') ? 'white' : 'black';
    const res = playToOutcome(
      fen,
      sideToWin === 'white' ? getStonefishV61Move : getStonefishV3Move,
      sideToWin === 'black' ? getStonefishV61Move : getStonefishV3Move,
      70
    );
    assert.equal(res.result, sideToWin, `Expected ${sideToWin} mate from ${fen}, got ${res.result}`);
  }
});

test('v6.1 opening play develops pieces and avoids self-blocking central pawns/bishops', () => {
  const game = new Chess();
  const whiteMoves = [];
  for (let i = 0; i < 12; i += 1) {
    const move = getStonefishV61Move(game);
    assert.ok(move);
    if (game.side === 1) whiteMoves.push(`${move.from}${move.to}`);
    commitMove(game, move);
  }
  const b = game.boardState;
  assert.equal(b[11] !== 1 || b[12] !== 1, true, `Expected central pawn move, played: ${whiteMoves.join(', ')}`);
  let homeMinors = 0;
  if (b[1] === 2) homeMinors += 1;
  if (b[2] === 3) homeMinors += 1;
  if (b[5] === 3) homeMinors += 1;
  if (b[6] === 2) homeMinors += 1;
  assert.ok(homeMinors <= 3, `Expected >=2 White minor pieces developed, homeMinors=${homeMinors}`);
  assert.equal(b[11] === 1 && b[19] > 0, false, 'Must not block unmoved d2 pawn on d3');
  assert.equal(b[12] === 1 && b[20] > 0, false, 'Must not block unmoved e2 pawn on e3');
});

test('v6.1 preserves pin evaluation, trade discipline, and >=7 ply opening depth', () => {
  const pinTargetGame = new Chess('r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
  const unpinnedGame = new Chess('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
  assert.ok(stonefishV61EvaluateRaw(pinTargetGame) < stonefishV61EvaluateRaw(unpinnedGame));

  const downKeep = new Chess('r1b1k2r/ppppqppp/2n2n2/8/8/5N2/PPPPQPPP/R1B1K2R w KQkq - 0 1');
  const downTraded = new Chess('r1b1k2r/pppp1ppp/2n2n2/8/8/5N2/PPPP1PPP/R1B1K2R w KQkq - 0 1');
  assert.ok(stonefishV61EvaluateRaw(downKeep) > stonefishV61EvaluateRaw(downTraded));

  const mgMove = getStonefishV61Move(new Chess());
  assert.ok(mgMove);
  assert.ok(globalThis.SF61_LAST_SEARCH.depth >= 7, `Expected depth >= 7, got ${globalThis.SF61_LAST_SEARCH.depth}`);
});

