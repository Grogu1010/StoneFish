'use strict';
// Resume a recorded development game with fresh engine state and intact
// history. These selected continuations are excluded from match statistics.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {fixtures} = require('./v6_5_cycle_exit.json');
const [model,index,back='0'] = process.argv.slice(2);
const fixture = fixtures[Number(index)];
assert.ok(fixture && Number.isInteger(+back) && +back >= 0);
const moves = fixture.moves.split(' ');
assert.ok(2*back <= moves.length);
const files = ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js',model];
const c = vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
vm.runInContext(files.map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;', c);
const game = new c.Chess();
function play(u) {
  assert.ok(game.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
}
fixture.opening.split(' ').forEach(play);
game.armxObservationStartPly = game.historyStack.length;
moves.slice(0,moves.length-2*back).forEach(play);
const side = game.side;
console.log(JSON.stringify({index,back,job:fixture.job,id:fixture.id,fen:game.fen(),side}));
const snapshot = () => JSON.stringify([game.fen(),[...game.positionCounts],game.historyStack.length]);
while (!game.game_over()) {
  const before = snapshot();
  const version = game.side === side ? '65' : '64';
  const m = c['getStonefishV'+version+'Move'](game);
  const s = c['SF'+version+'_LAST_SEARCH'];
  assert.equal(snapshot(),before);
  assert.ok(m && game.move(m));
  console.log(JSON.stringify({version,move:m.from+m.to+(m.promotion||''),depth:s.depth,score:s.score,
    ms:s.ms,escape:s.escape||null,seen:game.positionCounts.get(game.fastPositionKey()),fen:game.fen()}));
}
const outcome = game.in_checkmate() ? (game.side===side?'loss':'win') : 'draw';
console.log(JSON.stringify({outcome,threefold:game.positionCounts.get(game.fastPositionKey())>=3}));
