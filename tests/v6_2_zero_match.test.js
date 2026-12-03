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

const engineSource = engineFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n\n');
function loadEngine() {
  const context = vm.createContext({ performance, console });
  vm.runInContext(engineSource, context, { filename: 'stonefish-v6_2-zero-match-benchmark.js' });
  return context;
}
const baselineEngine = loadEngine();
const zeroEngine = process.env.STONEFISH_ISOLATED_MATCH === '1' ? loadEngine() : baselineEngine;
const { getStonefishV62Move } = baselineEngine;
const { getStonefishV62ZeroMove } = zeroEngine;
const Chess = vm.runInContext('Chess', baselineEngine);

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

async function playGame(game, whiteFn, blackFn, maxPlies = 200) {
  const stats = { zeroMs: 0, zeroCalls: 0, zeroDepth: 0, zeroNodes: 0, firstZeroEndgame: null, recoveryMoves: 0 };

  for (let plies = 0; plies <= maxPlies; plies += 1) {
    if (!game.fastMoves().length) {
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

    if (plies === maxPlies) break;

    const fn = game.side === 1 ? whiteFn : blackFn;
    const isZero = fn === getStonefishV62ZeroMove;
    const started = performance.now();
    const move = await fn(game);

    if (isZero) {
      stats.zeroMs += performance.now() - started;
      const info = zeroEngine.SF62_ZERO_LAST_SEARCH || {};
      if (info.endgame && stats.firstZeroEndgame === null) {
        stats.firstZeroEndgame = { plies, fen: game.fen() };
      }
      stats.zeroCalls += 1;
      if (info.strategy === 'position recovery') stats.recoveryMoves += 1;
      stats.zeroDepth += Number(info.depth) || 0;
      stats.zeroNodes += Number(info.nodes) || 0;
    }

    if (!move || !game.move(move)) {
      return {
        outcome: game.side === 1 ? 'black' : 'white',
        plies: plies + 1,
        fen: game.fen(),
        illegal: true,
        stats
      };
    }
  }

  return { outcome: 'unfinished', plies: maxPlies, fen: game.fen(), stats };
}

function pointsFor(outcome, side) {
  if (outcome === 'draw') return 0.5;
  return outcome === side ? 1 : 0;
}

const ENDGAMES = [
  {
    name: 'king and pawn conversion',
    fen: '8/4P3/3K4/8/5k2/8/8/8 w - - 0 1',
    expected: 'win'
  },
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
    fen: 'k7/8/P1K5/8/1B6/8/8/8 w - - 0 1',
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

test('StoneFish v6.2 Zero scores at least as well as v6.2 in matched endgame games', { timeout: 900000 }, async () => {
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
      const result = await playGame(new Chess(pairing.fen), whiteFn, blackFn);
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
        && result.outcome !== 'draw') {
        expectationFailures.push(
          `${ending.name}: expected draw in ${pairing.label}, got ${result.outcome} after ${result.plies} plies (final FEN: ${result.fen})`
        );
      }
      if (ending.expected === 'win' && pairing.zeroRole === 'attacker'
        && result.outcome !== zeroSide) {
        expectationFailures.push(
          `${ending.name}: Zero failed to convert as ${zeroSide}; result ${result.outcome} after ${result.plies} plies (final FEN: ${result.fen})`
        );
      }

      console.log(`${ending.name} / ${pairing.label}: ${result.outcome} (${result.plies} plies)`);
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
    zeroWins: results.filter(result => result.zeroPoints === 1).length,
    zeroLosses: results.filter(result => result.v62Points === 1).length,
    draws: results.filter(result => result.outcome === 'draw').length,
    unfinished: results.filter(result => result.outcome === 'unfinished').length,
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

const OPENINGS = process.env.STONEFISH_MATCH_SUITE === 'additional' ? [
  ['Sicilian Defence', ['e2e4', 'c7c5', 'g1f3', 'd7d6']],
  ['English Opening', ['c2c4', 'e7e5', 'b1c3', 'g8f6']]
] : [
  ['Open game', ['e2e4', 'e7e5', 'g1f3', 'b8c6']],
  ['Queen’s Gambit', ['d2d4', 'd7d5', 'c2c4', 'e7e6']]
];

for (const [opening, moves] of OPENINGS) {
  test(`StoneFish full-game opening pair: ${opening}`, { timeout: 900000 }, async () => {
    const results = [];
    for (const zeroSide of ['white', 'black']) {
      const game = new Chess();
      for (const move of moves) {
        assert.ok(game.move({ from: move.slice(0, 2), to: move.slice(2) }), `Invalid opening move ${move}`);
      }
      const white = zeroSide === 'white' ? getStonefishV62ZeroMove : getStonefishV62Move;
      const black = zeroSide === 'black' ? getStonefishV62ZeroMove : getStonefishV62Move;
      const result = await playGame(game, white, black, 400);
      assert.equal(result.illegal, undefined);
      const outcome = result.outcome === zeroSide
        ? 'win'
        : result.outcome === 'white' || result.outcome === 'black' ? 'loss' : result.outcome;
      results.push({
        zeroSide,
        outcome,
        plies: result.plies,
        firstZeroEndgame: result.stats.firstZeroEndgame,
        recoveryMoves: result.stats.recoveryMoves,
        finalFen: result.fen
      });
      console.log(`${opening} / Zero as ${zeroSide}: ${outcome} (${result.plies} plies)`);
    }
    console.log(JSON.stringify({ opening, results }, null, 2));
    assert.ok(
      results.every(result => result.outcome === 'win' || result.outcome === 'draw'),
      'Zero must finish every full game with a win or draw'
    );
  });
}

test('StoneFish full-game recovery from a material deficit as either colour', { timeout: 30000 }, async () => {
  const deficits = [
    {
      name: 'Perpetual check',
      fen: '3n2k1/6p1/4P3/7Q/8/3K4/q7/r7 w - - 0 1',
      expected: 'draw'
    },
    {
      name: 'Légal mate after losing the queen',
      fen: 'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P3/2N5/PPPP1PPP/R1BbK2R w KQkq - 0 6',
      expected: 'win'
    }
  ];

  for (const { name, fen, expected } of deficits) {
    for (const zeroSide of ['white', 'black']) {
      const game = new Chess(zeroSide === 'white' ? fen : mirrorFen(fen));
      assert.ok(zeroEngine.stonefishV62EvaluateRaw(game) < -250);
      const white = zeroSide === 'white' ? getStonefishV62ZeroMove : getStonefishV62Move;
      const black = zeroSide === 'black' ? getStonefishV62ZeroMove : getStonefishV62Move;
      const result = await playGame(game, white, black, 40);
      const outcome = result.outcome === zeroSide ? 'win' : result.outcome;
      assert.equal(result.illegal, undefined);
      assert.equal(outcome, expected, `${name} / Zero as ${zeroSide}: ${JSON.stringify(result)}`);
      console.log(`${name} / Zero as ${zeroSide}: ${outcome} (${result.plies} plies)`);
    }
  }
});
