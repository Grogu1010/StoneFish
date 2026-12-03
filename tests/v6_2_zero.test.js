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

test('v6.2 Zero covers Q+minor vs Q+minor endings while delegating middlegames', () => {
  const qMinorEndgame = new Chess('6k1/5pp1/4b2p/8/8/4N2P/5PP1/3Qq1K1 w - - 0 1');
  const middlegame = new Chess('r2q1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2Q1RK1 w - - 0 1');
  assert.equal(stonefishV62ZeroIsEndgame(qMinorEndgame), true);
  assert.equal(stonefishV62ZeroIsEndgame(middlegame), false);
});

test('v6.2 Zero recognizes theoretical draws and endgame fortresses in raw eval', () => {
  assert.equal(stonefishV62ZeroEvaluateRaw(new Chess('4k3/8/8/8/8/8/4NN2/4K3 w - - 0 1')), 0);
  assert.equal(stonefishV62ZeroEvaluateRaw(new Chess('4k3/8/8/8/8/8/4B3/4K3 w - - 0 1')), 0);

  const wrongBishopRP = stonefishV62ZeroEvaluateRaw(new Chess('7k/8/8/7P/8/8/8/4KB2 w - - 0 1'));
  assert.ok(wrongBishopRP <= 180, `Expected wrong-bishop rook-pawn eval <= 180, got ${wrongBishopRP}`);

  const rbVsRCenter = Math.abs(stonefishV62ZeroEvaluateRaw(new Chess('8/4k3/8/8/4K3/4B3/3R4/5r2 b - - 0 1')));
  const rbVsRCorner = Math.abs(stonefishV62ZeroEvaluateRaw(new Chess('k7/8/8/8/4K3/4B3/3R4/5r2 b - - 0 1')));
  assert.ok(rbVsRCenter <= 160, `Expected R+B vs R fortress eval <= 160, got ${rbVsRCenter}`);
  assert.ok(rbVsRCorner > rbVsRCenter + 40, `Expected corner king (${rbVsRCorner}) to score worse than center king (${rbVsRCenter})`);
});

test('v6.2 Zero applies exact Rule of the Square and K+P opposition', () => {
  const outsideSquare = stonefishV62ZeroEvaluateRaw(new Chess('4k3/8/8/P7/8/8/8/4K3 w - - 0 1'));
  const insideSquare = stonefishV62ZeroEvaluateRaw(new Chess('4k3/8/8/8/P7/8/8/4K3 w - - 0 1'));
  assert.ok(outsideSquare >= 600, `Expected outside-square passer >= 600, got ${outsideSquare}`);
  assert.ok(insideSquare < 350, `Expected inside-square caught pawn < 350, got ${insideSquare}`);

  const hasOpp = stonefishV62ZeroEvaluateRaw(new Chess('8/8/4k3/8/4K3/4P3/8/8 b - - 0 1'));
  const lostOpp = stonefishV62ZeroEvaluateRaw(new Chess('8/8/4k3/8/4K3/4P3/8/8 w - - 0 1'));
  assert.ok(-hasOpp > lostOpp, 'Having the opposition in K+P should score higher than yielding it');
});

test('v6.2 Zero seeks repetition when losing and avoids repetition when winning', () => {
  const gDown = new Chess('4k3/8/8/8/8/8/r7/4K3 w - - 0 1');
  const repProbeDown = new Chess('4k3/8/8/8/8/8/r7/3K4 b - - 1 1');
  gDown.positionCounts.set(repProbeDown.fastPositionKey(), 2);
  const downMove = getStonefishV62ZeroMove(gDown);
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.drawMode, true);
  assert.ok(globalThis.SF62_ZERO_LAST_SEARCH.contempt < 0);
  assert.equal(downMove.from + downMove.to, 'e1d1');

  const gUp = new Chess('4k3/8/8/8/8/8/R7/4K3 w - - 0 1');
  const repProbeUp = new Chess('4k3/8/8/8/8/8/R7/3K4 b - - 1 1');
  gUp.positionCounts.set(repProbeUp.fastPositionKey(), 2);
  const upMove = getStonefishV62ZeroMove(gUp);
  assert.equal(globalThis.SF62_ZERO_LAST_SEARCH.drawMode, false);
  assert.ok(globalThis.SF62_ZERO_LAST_SEARCH.contempt > 0);
  assert.notEqual(upMove.from + upMove.to, 'e1d1');
  assert.ok(globalThis.SF62_ZERO_LAST_SEARCH.rootScore > 400);
});

test('v6.2 Zero isolates Warm TT cleanly across independent games', () => {
  const g1 = new Chess('4k3/8/8/4K3/4P3/8/8/8 w - - 0 1');
  const m1 = getStonefishV62ZeroMove(g1);
  assert.ok(m1);

  const g2 = new Chess('6k1/5p2/6p1/8/8/5P2/6PK/8 w - - 0 1');
  const m2 = getStonefishV62ZeroMove(g2);
  assert.ok(m2);
  assert.ok(g2.fastMoves().some(raw =>
    g2._alg(raw.from) === m2.from && g2._alg(raw.to) === m2.to
  ));
});

