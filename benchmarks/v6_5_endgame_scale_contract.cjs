'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const [parent, candidate, ...labels] = process.argv.slice(2);
assert.ok(parent && candidate);
const common = ['StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js', 'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js', 'ARMX/ARMX_1_5_Ultra.js', 'models/v6_2.js', 'models/v6_2_zero.js',
  'models/v6_4.js'].map(file => fs.readFileSync(file, 'utf8')).join('\n;\n');
function load(file) {
  const c = vm.createContext({ console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout });
  vm.runInContext(common + '\n;\n' + fs.readFileSync(file, 'utf8') + '\n;globalThis.Chess=Chess;', c);
  return c;
}
const a = load(parent), b = load(candidate);
const standard = new a.Chess().fen();
const mate = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
const fixtures = [
  standard, mate, '8/4P3/8/8/8/8/7k/4K3 w - - 0 1',
  '8/5pk1/8/5P2/8/5K2/8/8 w - - 0 1',
  '8/8/3k4/7p/8/5B2/5P2/4K3 w - - 0 1',
  'r6k/8/8/P7/8/8/8/R6K w - - 0 1',
  'r6k/8/8/P7/8/8/8/R6K b - - 0 1',
  '2b2r2/p1N1bkp1/3p1n1p/1B2p3/4P3/4B3/P4PPP/R5K1 b - - 1 18',
  '6k1/5p2/1p1P2p1/p7/P2QK3/5P2/8/6q1 b - - 6 53'
];
const weights = [0, 0, 1, 1, 2, 4, 0];
const expected = (game, score) => {
  const material = Array.from(game.boardState).filter(p => p && Math.abs(p) !== 6);
  const phase = material.reduce((sum, piece) => sum + weights[Math.abs(piece)], 0);
  const both = material.some(p => p > 0) && material.some(p => p < 0);
  return phase <= 6 && both ? score + Math.max(-150, Math.min(150, Math.trunc(-420 * score / 1000))) : score;
};
const uci = move => move.from + move.to + (move.promotion || '');
const rows = labels.flatMap(file => JSON.parse(fs.readFileSync(file, 'utf8')).rows);
let changed = 0;
for (const f of [...fixtures, ...rows.map(r => r.fen)]) {
  const board = new a.Chess(f);
  const base = a.stonefishV65EvaluateRaw(board);
  const derived = b.stonefishV65EvaluateRaw(new b.Chess(f));
  assert.equal(derived, expected(board, base), f);
  assert.equal(Math.sign(derived), Math.sign(base), f);
  changed += Number(base !== derived);
}
assert.ok(changed > 0);
function search(context, fen) {
  const board = new context.Chess(fen);
  const history = JSON.stringify([...board.positionCounts]);
  const move = context.getStonefishV65Move(board, { nodes: 32768, depth: 10 });
  const stats = context.SF65_LAST_SEARCH;
  assert.equal(board.fen(), fen);
  assert.equal(JSON.stringify([...board.positionCounts]), history);
  assert.ok(move && board.move(move));
  return { move: uci(move), score: stats.score, nodes: stats.nodes, depth: stats.depth };
}
assert.deepEqual(search(a, standard), search(b, standard));
assert.equal(search(b, mate).move, 'd1d8');
for (const fen of fixtures.slice(2)) search(b, fen);
console.log(JSON.stringify({ rawChecks: fixtures.length + rows.length, changed, legalSearches: fixtures.length }));
