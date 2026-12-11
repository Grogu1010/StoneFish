'use strict';
// Audit the saved continuations with the rules engine only. No historical
// move or position is an input to model construction or live search.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const Chess = vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
const {fixtures} = require('../benchmarks/v6_5_cycle_exit.json');
const {lines} = require('../benchmarks/v6_5_cycle_archive.json');
for (const [id, record] of lines.entries()) {
  const f = fixtures[record.index];
  test('game '+f.id+' continuation '+id+' ('+record.model+')', () => {
    const game = new Chess();
    function play(line) {
      for (const u of line) {
        assert.ok(!game.game_over(),'continued from terminal state');
        assert.ok(game.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
      }
    }
    const history = f.moves.split(' ');
    assert.ok(record.back >= 0 && 2*record.back <= history.length);
    play(f.opening.split(' '));
    play(history.slice(0,history.length-2*record.back));
    assert.equal(game.fen(),record.start);
    const us = game.side;
    play(record.moves.split(' '));
    assert.equal(game.fen(),record.final);
    assert.ok(game.game_over());
    assert.equal(game.in_checkmate() ? (us===game.side?'loss':'win') : 'draw',record.outcome);
    assert.equal(game.positionCounts.get(game.fastPositionKey())>=3,record.threefold);
  });
}
