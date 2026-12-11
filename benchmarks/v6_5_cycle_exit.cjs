'use strict';
// Replay the last candidate decision before each recorded repetition.
// Optional index and stride partition the fixtures for separate processes.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {fixtures} = require('./v6_5_cycle_exit.json');
const [model, offset='0', stride='1'] = process.argv.slice(2);
const c = vm.createContext({performance, console, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout});
const files = ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js',model];
vm.runInContext(files.map(f => fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;', c);
assert.ok(Number.isInteger(+stride) && +stride > 0 && Number.isInteger(+offset) && +offset >= 0 && +offset < +stride);
for (let i = +offset; i < fixtures.length; i += +stride) {
  const f = fixtures[i], g = new c.Chess();
  const play = u => assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  f.opening.split(' ').forEach(play);
  g.armxObservationStartPly = g.historyStack.length;
  f.moves.split(' ').forEach(play);
  const snapshot = () => JSON.stringify([g.fen(), [...g.positionCounts], g.historyStack.length]);
  const before = snapshot();
  play(f.played);
  if (f.reply) play(f.reply);
  assert.equal(g.positionCounts.get(g.fastPositionKey()),3);
  if (f.reply) g.undo();
  g.undo();
  assert.equal(snapshot(),before);
  c.stonefishV65ResetSearch();
  const m = c.getStonefishV65Move(g), s = c.SF65_LAST_SEARCH;
  assert.equal(snapshot(),before);
  assert.ok(g.move(m));
  const repeats = g.positionCounts.get(g.fastPositionKey()) >= 3;
  const replyDraw = !g.game_over() && g.fastMoves().some(r => {
    g._applyRaw(r,true);
    try { return g.positionCounts.get(g.fastPositionKey()) >= 3; }
    finally { g._undoRaw(); }
  });
  if (s.escape) assert.ok(!repeats && !replyDraw);
  console.log(JSON.stringify({i,job:f.job,id:f.id,move:m.from+m.to+(m.promotion||''),
    score:s.score,depth:s.depth,ms:s.ms,repeats,replyDraw,escape:s.escape||null}));
}
