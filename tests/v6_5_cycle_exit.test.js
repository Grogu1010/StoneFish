'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const {classifyCycle, cycleExit} = require('../scripts/experiment_v6_5_cycle_exit.cjs');
const Chess = vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
function setup(n) {
  const g = new Chess();
  const cycle = ['g1f3','g8f6','f3g1','f6g8'];
  for (let i=0; i<n; i++) {
    const u = cycle[i%4];
    assert.ok(g.move({from:u.slice(0,2),to:u.slice(2)}));
  }
  const raw = u => g.fastMoves().find(m => g._alg(m.from)+g._alg(m.to) === u);
  const pack = m => m.from | (m.to<<6);
  const repeat = raw(cycle[n%4]);
  const fresh = raw(g.side === 1 ? 'e2e4' : 'e7e5');
  const moves = [pack(repeat),pack(fresh)];
  return {g,repeat,fresh,review:(score,probe,ready=()=>true) =>
    cycleExit(g,moves,moves[0],14,score,12,200,probe,ready)};
}
test('distinguishes second occurrence, reply draw and immediate third without changing history', () => {
  for (const [n,risk] of [[3,0],[6,1],[7,2]]) {
    const {g,repeat,fresh} = setup(n);
    const before = JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
    assert.equal(classifyCycle(g,repeat).risk,risk);
    assert.equal(classifyCycle(g,fresh).risk,0);
    assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
  }
});
test('a strong score alone cannot justify repeating or accepting a weaker alternative', () => {
  const {review} = setup(3);
  assert.equal(review(250,()=>249),null);
  assert.equal(review(250,(_,d)=>d===14?-32000:300),null);
  assert.equal(review(250,()=>300,()=>false),null);
  assert.equal(review(250,()=>250).risk,3);
  assert.equal(review(12,()=>250),null);
});
test('a guaranteed draw reply caps even an optimistic score, with checks at two consecutive depths', () => {
  for (const n of [6,7]) {
    const {review} = setup(n);
    const depths = [];
    assert.equal(review(350,(_,d)=>{depths.push(d);return 90;}).score,90);
    assert.deepEqual(depths,[13,14]);
    assert.equal(review(12,()=>12),null);
    assert.equal(review(12,()=>64),null);
  }
});
