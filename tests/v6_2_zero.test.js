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

test('v6.2 Zero delegates non-endgames directly to v6.2', () => {
  const original = globalThis.getStonefishV62Move;
  const sentinel = { from: 'e2', to: 'e4', promotion: undefined };
  let calls = 0;
  globalThis.getStonefishV62Move = () => {
    calls += 1;
    return sentinel;
  };

  try {
    const result = getStonefishV62ZeroMove(new Chess());
    assert.equal(result, sentinel);
    assert.equal(calls, 1);
    assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.delegatedToV62, true);
  } finally {
    globalThis.getStonefishV62Move = original;
  }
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
