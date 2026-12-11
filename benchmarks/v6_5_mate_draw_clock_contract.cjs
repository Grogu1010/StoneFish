'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const [file] = process.argv.slice(2);
assert.ok(file, 'Pass the v6.5 candidate model');
const common = ['StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js', 'ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js', 'ARMX/ARMX_1_5_Ultra.js', 'models/v6_2.js', 'models/v6_2_zero.js',
  'models/v6_4.js', file].map(name => fs.readFileSync(name, 'utf8')).join('\n;\n');
const context = vm.createContext({ console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout });
vm.runInContext(common + '\n;globalThis.Chess=Chess;', context);

function search(fen, options) {
  const game = new context.Chess(fen);
  const history = JSON.stringify([...game.positionCounts]);
  const move = context.getStonefishV65Move(game, options);
  const { score } = context.SF65_LAST_SEARCH;
  assert.equal(game.fen(), fen);
  assert.equal(JSON.stringify([...game.positionCounts]), history);
  assert.ok(move && game.move(move));
  return { game, score };
}

let cases = 0;
for (const board of ['7k/8/5KQ1/8/8/8/8/8 w', '8/8/8/8/8/5kq1/8/7K b']) {
  for (const clock of [0, 98, 99]) {
    for (const options of [undefined, { nodes: 65536, depth: 12 }]) {
      const fen = board + ' - - ' + clock + ' 1';
      const { game, score } = search(fen, options);
      assert.ok(game.in_checkmate(), fen);
      assert.equal(game.halfmove, clock + 1, fen);
      assert.equal(score, 29999, fen);
      cases++;
    }
  }
}
for (const board of ['7k/8/8/6q1/8/8/8/K7 w', 'k7/8/8/8/6Q1/8/8/7K b']) {
  const fen = board + ' - - 99 1';
  const { game, score } = search(fen);
  assert.equal(game.in_checkmate(), false);
  assert.ok(game.in_draw());
  assert.equal(game.halfmove, 100);
  assert.ok(Math.abs(score) < 100);
  cases++;
}
console.log(JSON.stringify({ cases, confirmed: true }));
