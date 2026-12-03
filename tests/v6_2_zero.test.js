const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const engineFiles = [
  'StonefishChess.js',
  'models/v6.js',
  'models/v6_1.js',
  'ARMX/ARMX-preview.js',
  'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js',
  'models/v6_2.js',
  'models/v6_2_zero.js'
];

vm.runInThisContext(engineFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n\n'), {
  filename: 'stonefish-v6_2-zero-test-bundle.js'
});

test('v6.2 Zero is disabled in ordinary opening positions', () => {
  assert.equal(stonefishV62ZeroIsEndgame(new Chess()), false);
});

test('v6.2 Zero identifies simplified king-and-pawn endings', () => {
  const game = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(stonefishV62ZeroIsEndgame(game), true);
});

test('v6.2 Zero uses its own v6.2 engine in the opening', () => {
  const game = new Chess();
  const baselineSearch = globalThis.SF62_LAST_SEARCH;
  const move = getStonefishV62ZeroMove(game);
  assert.ok(game.move(move));
  assert.equal(globalThis.SF62_LAST_SEARCH, baselineSearch);
  assert.ok(globalThis.SF62_ZERO_LAST_SEARCH.depth > 0);
});

test('v6.2 Zero returns a legal move and promotes a clear passed pawn', () => {
  const game = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const move = getStonefishV62ZeroMove(game);
  assert.ok(move);
  assert.ok(game.fastMoves().some(raw =>
    game._alg(raw.from) === move.from
      && game._alg(raw.to) === move.to
      && (raw.promotion || 0) === (move.promotion ? ({ q: 5, r: 4, b: 3, n: 2 }[move.promotion] || 0) : 0)
  ), 'v6.2 Zero must return a legal move');
  assert.equal(move.from, 'a7');
  assert.equal(move.to, 'a8');
  assert.equal(move.promotion, 'q');
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.endgame, true);
});

test('v6.2 Zero takes the legal seventh-rank rook pawn in a wrong-colour-bishop draw', () => {
  const game = new Chess('k7/P7/2K5/8/1B6/8/8/8 b - - 0 1');
  const move = getStonefishV62ZeroMove(game);
  assert.ok(move);
  assert.equal(move.from, 'a8');
  assert.equal(move.to, 'a7');
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.specialMove, true);
  assert.ok(game.fastMoves().some(raw => raw.from === 56 && raw.to === 48),
    'the expected king capture must be legal');
});

test('v6.2 Zero does not apply the wrong-colour-bishop rule when the king capture is illegal', () => {
  const game = new Chess('k6r/P7/1K6/8/1B6/8/8/8 b - - 0 1');
  const move = getStonefishV62ZeroMove(game);
  assert.ok(move);
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.specialMove, undefined);
});


test('v6.2 Zero saves both colours in a drawn pawn ending by taking the pawn', () => {
  for (const [fen, expected] of [
    ['8/8/8/3k4/4P3/8/4K3/8 b - - 0 1', 'd5e4'],
    ['8/4k3/8/4p3/3K4/8/8/8 w - - 0 1', 'd4e5']
  ]) {
    const game = new Chess(fen);
    const move = getStonefishV62ZeroMove(game);
    assert.equal(move.from + move.to, expected);
    assert.equal(game.fen(), fen, 'probes must restore the game');
    game.move(move);
    assert.equal(game._insufficientMaterial(), true);
  }
});

test('v6.2 Zero converts rook and queen endings against tablebase defence', () => {
  for (const fen of [
    '8/8/3k4/8/8/3K4/8/7R w - - 0 1',
    '4k3/3q4/8/8/4K3/8/8/8 b - - 0 1'
  ]) {
    const game = new Chess(fen);
    let plies = 0;
    while (plies < 33 && game.fastMoves().length) {
      const move = getStonefishV62ZeroMove(game);
      assert.ok(game.move(move), 'tablebase must return a legal move');
      plies += 1;
    }
    assert.equal(game.in_checkmate(), true, `expected mate within 33 plies from ${fen}`);
  }
});

test('v6.2 Zero allows checkmate on the last ply of the fifty-move clock', () => {
  const game = new Chess('7k/8/5KQ1/8/8/8/8/8 w - - 99 1');
  const move = getStonefishV62ZeroMove(game);
  assert.ok(game.move(move));
  assert.equal(game.halfmove, 100);
  assert.equal(game.in_checkmate(), true);
});

test('v6.2 Zero reaches the wrong-colour bishop fortress before the pawn advances', () => {
  const game = new Chess('8/k7/2K5/8/PB6/8/8/8 b - - 0 1');
  const move = getStonefishV62ZeroMove(game);
  assert.equal(move.from + move.to, 'a7a8');
  assert.match(globalThis.SF62_ZERO_LAST_SEARCH.strategy, /fortress/);
});


test('v6.2 Zero activates after queens are traded into an ending with rooks and minors', () => {
  const beforeTrade = new Chess('2r1r1k1/p4np1/1pp5/5p1p/P2PqN1P/4P3/5PP1/1QR1R1K1 b - - 4 27');
  const afterTrade = new Chess('2r1r1k1/p4np1/1pp5/5p1p/P2P1N1P/4P3/5PP1/1R2R1K1 b - - 0 28');
  assert.equal(stonefishV62ZeroIsEndgame(beforeTrade), false);
  assert.equal(stonefishV62ZeroIsEndgame(afterTrade), true);
});

test('v6.2 Zero takes a verified threefold draw while behind in the middlegame', () => {
  const game = new Chess('r1bq1rk1/ppp2ppp/2n5/3p4/3P4/2P1P3/PP3PPP/R1BQ1K1R b - - 0 1');
  for (const uci of ['g8h8', 'f1e1', 'h8g8', 'e1f1', 'g8h8', 'f1e1', 'h8g8']) {
    assert.ok(game.move({ from: uci.slice(0, 2), to: uci.slice(2) }));
  }
  const fen = game.fen();
  const history = [...game.positionCounts];
  const move = getStonefishV62ZeroMove(game);
  assert.equal(move.from + move.to, 'e1f1');
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.strategy, 'position recovery');
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.endgame, false);
  assert.equal(game.fen(), fen);
  assert.deepEqual([...game.positionCounts], history);
  assert.ok(game.move(move));
  assert.equal(game.in_draw(), true);
});

test('v6.2 Zero proves a perpetual check from a rook and knight down', () => {
  const game = new Chess('3n2k1/6p1/4P3/7Q/8/3K4/q7/r7 w - - 0 1');
  assert.ok(stonefishV62EvaluateRaw(game) < -250);
  const fen = game.fen();
  const move = getStonefishV62ZeroMove(game);
  assert.equal(move.from + move.to, 'h5e8');
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.specialMove, true);
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.score, 0);
  assert.equal(game.fen(), fen);
  assert.equal(game.historyStack.length, 0);
  assert.equal(game.positionCounts.size, 1);

  for (let i = 0; i < 2; i += 1) {
    for (const [from, to] of [['h5', 'e8'], ['g8', 'h7'], ['e8', 'h5'], ['h7', 'g8']]) {
      if (game.in_check()) assert.equal(game.fastMoves().length, 1);
      assert.ok(game.move({ from, to }));
    }
  }
  assert.equal(game.in_draw(), true);
});

test('v6.2 Zero verifies a contested lead before it has to recover', () => {
  const fen = '2kr4/1b4r1/1Q1p4/3qp3/1R4Pp/2P2R2/P3B2K/8 b - - 0 29';
  const game = new Chess(fen);
  assert.ok(stonefishV62EvaluateRaw(game) > 130);
  const move = getStonefishV62ZeroMove(game);
  assert.equal(game.fen(), fen);
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.strategy, 'position recovery');
  assert.ok(game.move(move));
});

test('native recovery only scores a repeated position as drawn on its third occurrence', () => {
  const game = new Chess('r1bq1rk1/ppp2ppp/2n5/3p4/3P4/2P1P3/PP3PPP/R1BQ1K1R b - - 0 1');
  const play = uci => assert.ok(game.move({ from: uci.slice(0, 2), to: uci.slice(2) }));
  const cycle = ['g8h8', 'f1e1', 'h8g8'];
  const engine = createStonefishV62Engine({ exactRepetition: true });
  const scoreReturn = () => {
    const raw = game.fastMoves().find(move => game._alg(move.from) === 'e1' && game._alg(move.to) === 'f1');
    return engine.stonefishV62ScoreMoves(game, 2, 15000, [raw])[0];
  };

  cycle.forEach(play);
  const second = scoreReturn();
  assert.equal(second.terminal, false);
  assert.ok(second.score < -100, `second occurrence scored ${second.score}`);
  play('e1f1');
  cycle.forEach(play);
  const third = scoreReturn();
  assert.equal(third.terminal, true);
  assert.equal(third.score, 0);
});

test('Zero’s wider evaluation recognises an exposed king before an attack arrives', () => {
  const game = new Chess('2kr3r/ppp2ppp/2n5/3p4/6q1/1P5P/PB2NPP1/2KR1Q1R w - - 3 20');
  const engine = createStonefishV62Engine({ wideSearch: true, exactRepetition: true });
  assert.ok(engine.stonefishV62EvaluateRaw(game) < stonefishV62EvaluateRaw(game) - 25);
});

test('Zero’s wider evaluation recognises connected passed pawns with open promotion routes', () => {
  const game = new Chess('5b1k/8/8/PP6/8/8/4K3/4N3 w - - 0 1');
  const engine = createStonefishV62Engine({ wideSearch: true, exactRepetition: true });
  assert.ok(engine.stonefishV62EvaluateRaw(game) > stonefishV62EvaluateRaw(game) + 20);
});

test('Zero’s wider evaluation sees a pawn lever against an advanced piece for either colour', () => {
  const engine = createStonefishV62Engine({ wideSearch: true, exactRepetition: true });
  for (const fen of [
    'rn1qkbnr/pppp1ppp/8/4pb2/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 3',
    'rnbqkbnr/pppp1ppp/4p3/8/4PB2/8/PPPP1PPP/RN1QKBNR b KQkq - 0 3'
  ]) {
    const game = new Chess(fen);
    assert.ok(engine.stonefishV62EvaluateRaw(game) >= stonefishV62EvaluateRaw(game) + 15);
  }
});
