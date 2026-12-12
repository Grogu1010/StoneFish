'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const model = fs.readFileSync(process.argv[2],'utf8');
const begin = model.indexOf('function cycleReplyTarget');
const end = model.indexOf('function defensiveProofEligible');
assert.ok(begin >= 0 && end > begin);
const cycleExit = vm.runInNewContext(model.slice(begin,end)+'\ncycleExit');
assert.match(model,/W\.setContempt\(0\)/);
assert.match(model,/!recoveredMove && winningSearch\(prevScore\)/);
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
    cycleExit(g,moves,moves[0],14,score,probe,ready)};
}
for (const n of [3,6,7]) {
  const {g,review} = setup(n);
  const snapshot = () => JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
  const before = snapshot();
  for (const score of [-400,-30,0,18,65,149]) {
    assert.equal(review(score,()=>assert.fail('unexpected draw avoidance')),null);
  }
  assert.equal(review(200,()=>0),null);
  assert.equal(review(200,(_,depth)=>depth===14?149:210),null);
  assert.equal(review(200,()=>170)?.risk ?? null,n===3?null:n===6?1:2);
  assert.equal(review(200,()=>200).risk,n===3?3:n===6?1:2);
  assert.equal(snapshot(),before);
}
console.log('Verified neutral scoring and winning-only cycle reviews');
