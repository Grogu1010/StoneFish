'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { TABLE_SIZE, index, generatePawnEndgameTable } = require('../scripts/wasm_v65_pawn_endgame.cjs');

const root = path.resolve(__dirname, '..');
const table = generatePawnEndgameTable();
const files = ['StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js', 'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js', 'ARMX/ARMX_1_5_Ultra.js', 'models/v6_2.js', 'models/v6_2_zero.js',
  'models/v6_4.js', 'models/v6_5.js'];
const context = vm.createContext({ console, performance, atob, btoa, TextEncoder, TextDecoder });
vm.runInContext(files.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n;\n')
  + '\n;globalThis.Chess=Chess;', context);

function setup(pawn, king, defender, side, pawnSide = 1) {
  const g = new context.Chess('7k/8/8/8/8/8/8/K7 w - - 0 1');
  g.boardState.fill(0);
  g.positionCounts.clear();
  g._stonefishRuntimePositionKey = null;
  g._stonefishRuntimeMemo = null;
  const flip = pawnSide === 1 ? 0 : 56;
  g.boardState[pawn ^ flip] = pawnSide;
  g.boardState[king ^ flip] = 6 * pawnSide;
  g.boardState[defender ^ flip] = -6 * pawnSide;
  g.kingSq[pawnSide] = king ^ flip;
  g.kingSq[-pawnSide] = defender ^ flip;
  g.side = side * pawnSide;
  g.positionCounts.set(g.fastPositionKey(), 1);
  return g;
}

test('retrograde table satisfies the game rules with an independent move generator', () => {
  assert.equal(table.length, TABLE_SIZE);
  assert.equal(table.filter(Boolean).length, 111282);
  assert.equal(table.reduce((max, value) => Math.max(max, value), 0), 38);
  let checked = 0;
  let nonQueenWins = 0;
  for (let p = 8; p < 56; p++) for (let a = 0; a < 64; a++) for (let d = 0; d < 64; d++) {
    if (p === a || p === d || a === d) continue;
    // Check every seventh-rank position, and a deterministic sample of earlier ranks.
    if (p < 48 && ((p * 4099 + a * 139 + d * 61) % 29)) continue;
    for (const side of [1, -1]) {
      const game = setup(p, a, d, side);
      if (game._isAttacked(game.kingSq[-side], side)) continue;
      const moves = game.fastMoves();
      let queenWins = false;
      let rookWins = false;
      const outcomes = moves.map(move => {
        if (side === -1 && move.to === p) return 0;
        const pawn = side === 1 && move.from === p ? move.to : p;
        const king = side === 1 && move.from === a ? move.to : a;
        const defender = side === -1 ? move.to : d;
        if (!move.promotion) {
          const distance = table[index(pawn, king, defender, side === -1)];
          return distance ? distance + 1 : 0;
        }
        if (move.promotion < 4) return 0;
        game.fastApply(move);
        const wins = !game.fastMoves().some(reply => reply.to === move.to)
          && (game.in_check() || !game.in_draw());
        game.fastUndo();
        if (move.promotion === 5) queenWins = wins;
        if (move.promotion === 4) rookWins = wins;
        return Number(wins);
      });
      if (rookWins && !queenWins) nonQueenWins++;
      const expected = side === 1
        ? Math.min(...outcomes.filter(Boolean), Infinity)
        : !outcomes.length ? Number(game.in_check()) : outcomes.includes(0) ? 0 : Math.max(...outcomes);
      assert.equal(table[index(p, a, d, side === 1)], Number.isFinite(expected) ? expected : 0,
        'Wrong solved result for ' + game.fen());
      checked++;
    }
  }
  assert.ok(checked > 45_000);
  assert.ok(nonQueenWins > 0);
});

test('WASM uses the solved score with either side and file orientation', {
  skip: process.env.STONEFISH_V65_PAWN_ENDGAME !== '1'
}, () => {
  for (const [p, a, d] of [[52, 4, 15], [37, 21, 47], [48, 42, 56], [54, 45, 63]]) {
    for (const side of [1, -1]) for (const pawnSide of [1, -1]) for (const flip of [0, 7]) {
      const game = setup(p ^ flip, a ^ flip, d ^ flip, side, pawnSide);
      if (game._isAttacked(game.kingSq[-game.side], game.side)) continue;
      const distance = table[index(p, a, d, side === 1)];
      const expected = distance ? side * (820 - 4 * distance) : 0;
      assert.equal(context.stonefishV65EvaluateRaw(game), expected);
      if (game.game_over()) continue;
      const fen = game.fen();
      const history = JSON.stringify([...game.positionCounts]);
      const move = context.getStonefishV65Move(game, { nodes: 8192, depth: 8 });
      assert.equal(game.fen(), fen);
      assert.equal(JSON.stringify([...game.positionCounts]), history);
      assert.ok(move && game.move(move));
    }
  }
  for (const fen of [new context.Chess().fen(), '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1']) {
    assert.equal(context.stonefishV65EvaluateRaw(new context.Chess(fen)),
      context.stonefishV64EvaluateRaw(new context.Chess(fen)));
  }
});
