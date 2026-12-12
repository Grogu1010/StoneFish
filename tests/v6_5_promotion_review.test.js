'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Chess = vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
const {fixtures} = require('../benchmarks/v6_5_razor_transfer_oracle.json');
const {advancedPasser} = require('../scripts/experiment_v6_5_razor_race.cjs');
const position = fixtures.find(f=>f.gameId===99 && f.kind==='loss-drop');
const lines = require('../benchmarks/v6_5_promotion_review.json');

for (const {model,moves,fen,result} of lines) {
  test('Game 99 recorded continuation from move 58, '+model,()=>{
    const g = new Chess();
    function play(u) {
      assert.ok(!g.game_over());
      assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
    }
    (position.opening+' '+position.moves).split(' ').forEach(play);
    assert.equal(g.fen(),'8/1p2Kp2/5Pk1/PPr5/6p1/3p4/3R3P/8 w - - 1 58');
    assert.ok(advancedPasser(g.boardState,-g.side));
    moves.split(' ').forEach(play);
    assert.equal(g.fen(),fen);
    assert.ok(g.game_over());
    assert.equal(g.in_checkmate() ? (g.side===1?'loss':'win') : 'draw',result);
  });
}
