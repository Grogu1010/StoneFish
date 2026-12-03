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
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.delegatedToV62, true);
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
  const fen = 'r1bq1rk1/ppp2ppp/2n5/3p4/3P4/2P1P3/PP3PPP/R1BQK2R w - - 0 1';
  const game = new Chess(fen);
  const next = new Chess(fen);
  assert.ok(next.move({ from: 'e1', to: 'f1' }));
  game.positionCounts.set(next.fastPositionKey(), 2);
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

test('Zero advisor keeps a sound native move and offers an alternative to a losing move', async () => {
  const createAdvisor = require('../models/v6_2_zero_advisor.js');
  let onLine;
  const commands = [];
  const advisor = createAdvisor(() => ({
    subscribe(listener) { onLine = listener; },
    send(command) {
      commands.push(command);
      if (command === 'isready') onLine('readyok');
      else if (command.endsWith('e2e4')) {
        onLine('info depth 12 score cp 15');
        onLine('bestmove e2e4');
      } else if (command.endsWith('f2f3')) {
        onLine('info depth 12 score cp -90');
        onLine('bestmove f2f3');
      } else if (command === 'go nodes 600000') {
        onLine('info depth 15 score cp 12');
        onLine('bestmove d2d4');
      }
    },
    close() {}
  }));

  try {
    assert.equal(await advisor.suggest('position startpos', 'e2e4', 0), null);
    assert.deepEqual(await advisor.suggest('position startpos', 'f2f3', -15), { move: 'd2d4', score: 12 });
    assert.equal(commands.filter(command => command === 'go nodes 600000').length, 1);
  } finally {
    advisor.close();
  }
});
