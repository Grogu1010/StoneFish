const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');

const engineFiles = [
  'StonefishChess.js', 'models/v1.js', 'models/v2.js', 'models/v3.js',
  'models/v4.js', 'models/v4_5.js', 'models/v5.js', 'models/v5_pro.js',
  'models/v5_5.js', 'models/v6.js', 'models/v6_1.js',
  'ARMX/ARMX-preview.js', 'ARMX/ARMX.js', 'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js', 'models/v6_2.js', 'models/v6_2_zero.js'
];
vm.runInThisContext(engineFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n\n'), {
  filename: 'stonefish-v62-zero-match-benchmark.js'
});

const positions = [
  { name: 'two connected passers vs bare king', fen: '8/8/4k3/8/8/4K3/PP6/8 w - - 0 1', winningSide: 'white' },
  { name: 'rook and pawn vs rook', fen: '4k3/8/8/8/8/4K3/4P3/4R3 w - - 0 1', winningSide: 'white' },
  { name: 'extra-pawn king ending', fen: '8/4k3/8/2p5/2P5/4K3/PP6/8 w - - 0 1', winningSide: 'white' }
];

function playMove(game, move) {
  if (!move) throw new Error('Engine returned no move');
  if (move._raw) {
    game._applyRaw(move._raw, true);
    return;
  }
  const played = game.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
  if (!played) throw new Error(`Illegal move ${move.from}-${move.to} in ${game.fen()}`);
}

function terminal(game) {
  if (game.in_checkmate()) return game.side === 1 ? 'black' : 'white';
  if (!game.fastHasLegalMove()) return game.in_check() ? (game.side === 1 ? 'black' : 'white') : 'draw';
  if (game.halfmove >= 100 || game._insufficientMaterial()) return 'draw';
  if ((game.positionCounts.get(game.fastPositionKey()) || 0) >= 3) return 'draw';
  return null;
}

function playGame(position, zeroSide, maxPlies = 120) {
  const game = new Chess(position.fen);
  const stats = { v62: 0, zero: 0, zeroEndgameCalls: 0, zeroDepthTotal: 0, zeroNodesTotal: 0 };
  for (let ply = 0; ply < maxPlies; ply += 1) {
    const result = terminal(game);
    if (result) return { result, plies: ply, finalFen: game.fen(), stats };
    const side = game.side === 1 ? 'white' : 'black';
    const isZero = side === zeroSide;
    const started = performance.now();
    const move = isZero ? getStonefishV62ZeroMove(game) : getStonefishV62Move(game);
    const elapsed = performance.now() - started;
    if (isZero) {
      stats.zero += elapsed;
      if (globalThis.SF62_ZERO_LAST_SEARCH && globalThis.SF62_ZERO_LAST_SEARCH.endgame) {
        stats.zeroEndgameCalls += 1;
        stats.zeroDepthTotal += globalThis.SF62_ZERO_LAST_SEARCH.depth || 0;
        stats.zeroNodesTotal += globalThis.SF62_ZERO_LAST_SEARCH.nodes || 0;
      }
    } else stats.v62 += elapsed;
    playMove(game, move);
  }
  return { result: 'draw (ply cap)', plies: maxPlies, finalFen: game.fen(), stats };
}

test('v6.2 Zero head-to-head endgame tournament vs v6.2', { timeout: 900000 }, () => {
  const rows = [];
  for (const position of positions) {
    // Run both colours from each exact FEN. This avoids giving Zero a colour-only advantage.
    for (const zeroSide of ['white', 'black']) {
      const result = playGame(position, zeroSide);
      rows.push({
        position: position.name,
        zeroSide,
        advantagedSide: position.winningSide,
        outcome: result.result,
        plies: result.plies,
        zeroEndgameCalls: result.stats.zeroEndgameCalls,
        averageZeroDepth: result.stats.zeroEndgameCalls
          ? Number((result.stats.zeroDepthTotal / result.stats.zeroEndgameCalls).toFixed(2)) : 0,
        zeroThinkMs: Number(result.stats.zero.toFixed(1)),
        v62ThinkMs: Number(result.stats.v62.toFixed(1)),
        finalFen: result.finalFen
      });
    }
  }

  const score = rows.reduce((total, row) => {
    if (row.outcome === row.zeroSide) return total + 1;
    if (row.outcome === 'draw' || row.outcome === 'draw (ply cap)') return total + 0.5;
    return total;
  }, 0);

  console.log('\nSTONEFISH V6.2 ZERO HEAD-TO-HEAD RESULTS');
  console.log(JSON.stringify({ games: rows.length, zeroScore: score, maximumScore: rows.length, rows }, null, 2));
  assert.equal(rows.length, positions.length * 2);
  assert.ok(rows.every(row => row.plies > 0), 'Every match must play at least one move');
});
