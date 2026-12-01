const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engineFiles = [
  'StonefishChess.js',
  'models/v1.js', 'models/v2.js', 'models/v3.js', 'models/v4.js',
  'models/v4_5.js', 'models/v5.js', 'models/v5_pro.js', 'models/v5_5.js',
  'models/v6.js', 'models/v6_1.js',
  'ARMX/ARMX-preview.js', 'ARMX/ARMX.js', 'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js', 'models/v6_1_armx15_full.js'
];

vm.runInThisContext(engineFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n\n'), {
  filename: 'stonefish-v6_1-armx15-full-test-bundle.js'
});

const FIXED_SEARCH = { maxDepth: 6, maxTimeMs: 8000, softNodes: 2000000, hardNodes: 3000000 };

function flipFen(fen) {
  const parts = fen.trim().split(/\s+/);
  const rows = parts[0].split('/').reverse().map(r =>
    r.replace(/[a-zA-Z]/g, ch => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
  );
  const side = parts[1] === 'w' ? 'b' : 'w';
  let castling = '-';
  if (parts[2] && parts[2] !== '-') {
    let c = '';
    if (parts[2].includes('k')) c += 'K';
    if (parts[2].includes('q')) c += 'Q';
    if (parts[2].includes('K')) c += 'k';
    if (parts[2].includes('Q')) c += 'q';
    castling = c || '-';
  }
  let ep = '-';
  if (parts[3] && parts[3] !== '-') {
    ep = parts[3][0] + (9 - Number(parts[3][1]));
  }
  return `${rows.join('/')} ${side} ${castling} ${ep} ${parts[4] || '0'} ${parts[5] || '1'}`;
}

function play(game, ...moves) {
  for (const m of moves) {
    assert.ok(game.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || 'q' }), m);
  }
  return game;
}

function commitMove(game, move) {
  if (!move) return null;
  if (move._raw) {
    game._applyRaw(move._raw, true);
    return move;
  }
  return game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
}

function playToOutcome(fen, whiteFn, blackFn, maxPlies = 70) {
  const game = new Chess(fen);
  let plies = 0;
  while (plies < maxPlies) {
    if (game.in_checkmate()) return { result: game.side === 1 ? 'black' : 'white', plies };
    if (game.halfmove >= 100 || game._insufficientMaterial()) return { result: 'draw', plies };
    if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) return { result: 'draw-rep', plies };
    if (!game.fastHasLegalMove()) return { result: game.in_check() ? (game.side === 1 ? 'black' : 'white') : 'stalemate', plies };
    const fn = game.side === 1 ? whiteFn : blackFn;
    const move = fn(game);
    assert.ok(move, `Engine returned null on ${game.fen()}`);
    assert.ok(commitMove(game, move), `Illegal move ${JSON.stringify(move)} on ${game.fen()}`);
    plies += 1;
  }
  return { result: 'max-plies', plies };
}

test('v6.1 w/ARMX 1.5 static evaluation satisfies strict color-flip symmetry', () => {
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    '4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1'
  ];
  for (const fen of fens) {
    const a = stonefishV61Armx15FullEvaluateRaw(new Chess(fen));
    const b = stonefishV61Armx15FullEvaluateRaw(new Chess(flipFen(fen)));
    assert.equal(a, b, `Symmetry mismatch on ${fen}: ${a} !== ${b}`);
  }
});

test('v6.1 w/ARMX 1.5 evaluation cache and search telemetry work cleanly', () => {
  stonefishV61Armx15FullClearEvalCache();
  const game = new Chess('r3k2r/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R2Q1RK1 w kq - 0 1');
  const first = stonefishV61Armx15FullEvaluateRaw(game);
  const second = stonefishV61Armx15FullEvaluateRaw(game);
  assert.equal(second, first);
  const stats = stonefishV61Armx15FullEvalCacheStats();
  assert.ok(stats.hits >= 1);
  assert.ok(stats.size >= 65536);

  const move = getStonefishV61Armx15FullMove(game, FIXED_SEARCH);
  assert.ok(move && game.fastMoves().some(r => game._alg(r.from) === move.from && game._alg(r.to) === move.to));
  const last = globalThis.SF61_ARMX15_FULL_LAST_SEARCH;
  assert.ok(last && last.depth === FIXED_SEARCH.maxDepth);
  assert.equal(stonefishV61Armx15FullLastDepth(), FIXED_SEARCH.maxDepth);
  assert.ok(last.nodes > 0 && Number.isFinite(last.ms));
});

test('v6.1 w/ARMX 1.5 checkmates decisively in K+Q vs K and K+R vs K endgames', () => {
  const kqRes = playToOutcome('8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1', getStonefishV61Armx15FullMove, getStonefishV3Move, 50);
  assert.equal(kqRes.result, 'white');
  const krRes = playToOutcome('8/8/3k4/8/8/3K4/8/7R w - - 0 1', getStonefishV61Armx15FullMove, getStonefishV3Move, 70);
  assert.equal(krRes.result, 'white');
});

test('ARMX 1.5 notebook maintains side isolation, undo/reset cleanup, and opening exclusion', () => {
  const game = play(new Chess(), 'e2e4', 'e7e5', 'g1f3');
  const white = armx15FullSyncNotebook(game, 1, stonefishV61Armx15FullEvaluateRaw);
  const black = armx15FullSyncNotebook(game, -1, stonefishV61Armx15FullEvaluateRaw);
  assert.notEqual(white, black);
  play(game, 'b8c6');
  assert.equal(armx15FullSyncNotebook(game, 1, stonefishV61Armx15FullEvaluateRaw), white);
  assert.equal(armx15FullSyncNotebook(game, -1, stonefishV61Armx15FullEvaluateRaw), black);
  assert.equal(white.oppMoves, 2);
  assert.equal(black.oppMoves, 2);

  // Branch replacement after undo must discard stale notes
  game.fastUndo();
  play(game, 'd7d6');
  const replaced = armx15FullSyncNotebook(game, 1, stonefishV61Armx15FullEvaluateRaw);
  assert.notEqual(replaced, white);
  assert.equal(replaced.replay.fastPositionKey(), game.fastPositionKey());

  // game.reset() clears accumulated observations
  game.reset();
  const fresh = armx15FullSyncNotebook(game, 1, stonefishV61Armx15FullEvaluateRaw);
  assert.equal(fresh.oppMoves, 0);
  assert.equal(fresh.ourMoves, 0);

  // Seeded opening exclusion
  const seeded = play(new Chess(), 'e2e4', 'd7d5', 'e4d5', 'd8d5');
  seeded.armxObservationStartPly = seeded.historyStack.length;
  const beforeObs = armx15FullSyncNotebook(seeded, 1, stonefishV61Armx15FullEvaluateRaw);
  assert.equal(beforeObs.oppMoves, 0);
  assert.equal(beforeObs.ourMoves, 0);
  play(seeded, 'b1c3', 'd5a5');
  const afterObs = armx15FullSyncNotebook(seeded, 1, stonefishV61Armx15FullEvaluateRaw);
  assert.equal(afterObs.ourMoves, 1);
  assert.equal(afterObs.oppMoves, 1);
});

test('ARMX 1.5 finalist selector respects strict search-integrity bounds', () => {
  const game = new Chess();
  const legal = game.fastMoves();
  const bigGap = [
    { raw: legal[0], score: 100, verified: true },
    { raw: legal[1], score: 50, verified: true }
  ];
  assert.equal(armx15FullSelectFinalist(game, bigGap, null, null), bigGap[0]);

  const mateScore = [
    { raw: legal[0], score: 29500, verified: true },
    { raw: legal[1], score: 29498, verified: true }
  ];
  assert.equal(armx15FullSelectFinalist(game, mateScore, null, null), mateScore[0]);
});
