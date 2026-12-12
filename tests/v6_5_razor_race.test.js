const {test} = require('node:test');
const assert = require('node:assert/strict');
const {advancedPasser} = require('../scripts/experiment_v6_5_razor_race.cjs');

for (const side of [1,-1]) {
  test('Enemy passer detection for side '+side, () => {
    for (const file of [0,3,7]) {
      const board = new Int8Array(64);
      const sq = (side === 1 ? 40 : 16) + file;
      board[sq - 8*side] = side;
      assert.equal(advancedPasser(board,side),false);
      board[sq] = side;
      assert.equal(advancedPasser(board,side),true);
      assert.equal(advancedPasser(board,-side),false);
      for (const other of [0,1,2,3,4,5,6,7]) {
        const ahead = sq-file+other+8*side;
        board[ahead] = -side;
        assert.equal(advancedPasser(board,side),Math.abs(file-other)>1);
        board[ahead] = 0;
      }
    }
  });
}
