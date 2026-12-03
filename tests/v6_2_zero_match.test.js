// Matched-colour head-to-head suite for conversion and defensive endgames.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const engineFiles = [
  'StonefishChess.js',
  'models/v1.js',
  'models/v2.js',
  'models/v3.js',
  'models/v4.js',
  'models/v4_5.js',
  'models/v5.js',
  'models/v5_pro.js',
  'models/v5_5.js',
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
  filename: 'stonefish-v6_2-zero-match-benchmark.js'
});

function commitMove(game, move) {
  if (!move) return false;
  if (move._raw) {
    game._applyRaw(move._raw, true);
    return true;
  }
  return !!game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
}

function mirrorFen(fen) {
  const fields = fen.trim().split(/\s+/);
  const placement = fields[0].split('/').reverse().map(rank =>
    rank.replace(/[prnbqk]/gi, piece =>
      piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase()
    )
  ).join('/');
  fields[0] = placement;
  fields[1] = fields[1] === 'w' ? 'b' : 'w';
  return fields.join(' ');
}

function playFromFen(fen, whiteFn, blackFn, maxPlies = 100) {
  const game = new Chess(fen);
  const stats = { zeroMs: 0, zeroCalls: 0, zeroDepth: 0, zeroNodes: 0 };

  for (let plies = 0; plies < maxPlies; plies += 1) {
    if (!game.fastHasLegalMove()) {
      return {
        outcome: game.in_check() ? (game.side === 1 ? 'black' : 'white') : 'draw',
        plies,
        fen: game.fen(),
        stats
      };
    }
    if (game.halfmove >= 100 || game._insufficientMaterial()) {
      return { outcome: 'draw', plies, fen: game.fen(), stats };
    }
    if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) {
      return { outcome: 'draw', plies, fen: game.fen(), stats };
    }

    const fn = game.side === 1 ? whiteFn : blackFn;
    const isZero = fn === getStonefishV62ZeroMove;
    const started = performance.now();
    const move = fn(game);

    if (isZero) {
      stats.zeroMs += performance.now() - started;
      const info = globalThis.SF62_ZERO_LAST_SEARCH || {};
      stats.zeroCalls += 1;
      stats.zeroDepth += Number(info.depth) || 0;
      stats.zeroNodes += Number(info.nodes) || 0;
    }

    if (!commitMove(game, move)) {
      return {
        outcome: game.side === 1 ? 'black' : 'white',
        plies: plies + 1,
        fen: game.fen(),
        illegal: true,
        stats
      };
    }
  }

  return { outcome: 'draw-max-plies', plies: maxPlies, fen: game.fen(), stats };
}

function pointsFor(outcome, side) {
  if (outcome === 'draw' || outcome === 'draw-max-plies') return 0.5;
  return outcome === side ? 1 : 0;
}

const ENDGAMES = [
  {
    name: 'queen versus king conversion',
    fen: '8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1'
  },
  {
    name: 'rook versus king conversion',
    fen: '8/8/3k4/8/8/3K4/8/7R w - - 0 1'
  },
  {
    name: 'bishop and knight versus king conversion',
    fen: '8/8/8/4k3/8/8/3B4/4KN2 w - - 0 1'
  },
  {
    name: 'wrong-colour bishop and rook-pawn draw',
    fen: 'k7/P7/2K5/8/1B6/8/8/8 b - - 0 1',
    expected: 'draw'
  },
  {
    name: 'Philidor rook-and-pawn drawing defence',
    fen: '8/4k3/7r/8/4P3/4K3/8/R7 b - - 0 1',
    expected: 'draw'
  },
  {
    name: 'Lucena-style rook-and-pawn winning conversion',
    fen: '1r2k3/R7/4K3/4P3/8/8/8/8 w - - 0 1',
    expected: 'win'
  },
  {
    name: 'queen versus rook conversion',
    fen: '8/8/8/8/4k3/8/2r5/K3Q3 b - - 0 1',
    expected: 'win'
  }
];

test('StoneFish v6.2 Zero scores at least as well as v6.2 in matched endgame games', { timeout: 900000 }, () => {
  let zeroAttackerPoints = 0;
  let v62AttackerPoints = 0;
  let zeroDefenderPoints = 0;
  let v62DefenderPoints = 0;
  const results = [];
  const expectationFailures = [];

  for (const ending of ENDGAMES) {
    const pairings = [
      { label: 'Zero attacks as White', fen: ending.fen, white: 'zero', black: 'v62', zeroRole: 'attacker' },
      { label: 'v6.2 attacks as White', fen: ending.fen, white: 'v62', black: 'zero', zeroRole: 'defender' },
      { label: 'Zero attacks as Black', fen: mirrorFen(ending.fen), white: 'v62', black: 'zero', zeroRole: 'attacker' },
      { label: 'v6.2 attacks as Black', fen: mirrorFen(ending.fen), white: 'zero', black: 'v62', zeroRole: 'defender' }
    ];

    for (const pairing of pairings) {
      const whiteFn = pairing.white === 'zero' ? getStonefishV62ZeroMove : getStonefishV62Move;
      const blackFn = pairing.black === 'zero' ? getStonefishV62ZeroMove : getStonefishV62Move;
      const result = playFromFen(pairing.fen, whiteFn, blackFn, 100);
      assert.equal(result.illegal, undefined, `${ending.name}: illegal move in ${pairing.label}`);

      const zeroSide = pairing.white === 'zero' ? 'white' : 'black';
      const v62Side = pairing.white === 'v62' ? 'white' : 'black';
      const zeroPoints = pointsFor(result.outcome, zeroSide);
      const v62Points = pointsFor(result.outcome, v62Side);

      if (pairing.zeroRole === 'attacker') {
        zeroAttackerPoints += zeroPoints;
        v62DefenderPoints += v62Points;
      } else {
        v62AttackerPoints += v62Points;
        zeroDefenderPoints += zeroPoints;
      }

      if (ending.expected === 'draw' && pairing.zeroRole === 'defender'
        && result.outcome !== 'draw' && result.outcome !== 'draw-max-plies') {
        expectationFailures.push(
          `${ending.name}: expected draw in ${pairing.label}, got ${result.outcome} after ${result.plies} plies (final FEN: ${result.fen})`
        );
      }
      if (ending.expected === 'win'
        && result.outcome !== (pairing.zeroRole === 'attacker' ? zeroSide : v62Side)) {
        expectationFailures.push(
          `${ending.name}: Zero failed to convert as ${zeroSide}; result ${result.outcome} after ${result.plies} plies (final FEN: ${result.fen})`
        );
      }

      results.push({
        position: ending.name,
        pairing: pairing.label,
        outcome: result.outcome,
        plies: result.plies,
        zeroRole: pairing.zeroRole,
        zeroPoints,
        v62Points,
        zeroCalls: result.stats.zeroCalls,
        averageZeroDepth: result.stats.zeroCalls
          ? Number((result.stats.zeroDepth / result.stats.zeroCalls).toFixed(2)) : 0,
        averageZeroNodes: result.stats.zeroCalls
          ? Math.round(result.stats.zeroNodes / result.stats.zeroCalls) : 0,
        zeroThinkMs: Number(result.stats.zeroMs.toFixed(1))
      });
    }
  }

  const summary = {
    benchmark: 'StoneFish v6.2 Zero vs v6.2 — matched-colour endgame suite',
    games: results.length,
    zeroAttackerPoints,
    v62AttackerPoints,
    zeroDefenderPoints,
    v62DefenderPoints,
    expectationFailures,
    results
  };
  console.log(JSON.stringify(summary, null, 2));

  assert.deepEqual(expectationFailures, [], expectationFailures.join('\\n'));
  assert.ok(
    zeroAttackerPoints >= v62AttackerPoints,
    `Zero converted fewer endgames than v6.2: Zero ${zeroAttackerPoints}, v6.2 ${v62AttackerPoints}`
  );
  assert.ok(
    zeroDefenderPoints >= v62DefenderPoints,
    `Zero saved fewer endgames than v6.2: Zero ${zeroDefenderPoints}, v6.2 ${v62DefenderPoints}`
  );
});
