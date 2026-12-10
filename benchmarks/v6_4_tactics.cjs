'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const files = [
  'StonefishChess.js', 'ARMX/ARMX-preview.js', 'ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js', 'ARMX/ARMX_1_5.js', 'ARMX/ARMX_1_5_Ultra.js',
  'models/v6_2.js', 'models/v6_2_zero.js', 'models/v6_3.js', 'models/v6_4.js'
];
const ctx = vm.createContext({ performance, console });
vm.runInContext(files.map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n\n') + '\nglobalThis.Chess = Chess;', ctx);
const positions = [
  ['white mate', '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1'],
  ['black mate', '3q2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1'],
  ['mate with rook', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'],
  ['promotion mate', 'k7/2P5/1K6/8/8/8/8/8 w - - 0 1'],
  ['queen mating net', '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1'],
];
function publicMove(game, raw) {
  return { from: game._alg(raw.from), to: game._alg(raw.to), promotion: raw.promotion ? game._typeChar(raw.promotion) : undefined };
}
for (const [name, fen] of positions) {
  const game = new ctx.Chess(fen);
  const mates = [];
  for (const raw of game.fastMoves()) {
    const m = publicMove(game, raw);
    const test = new ctx.Chess(fen);
    assert.ok(test.move(m), name);
    if (test.in_checkmate()) mates.push(m.from + m.to + (m.promotion || ''));
  }
  assert.ok(mates.length, 'Invalid fixture: ' + name + ' has no mate in one');
  for (const [label, choose, reset] of [
    ['v6.3', ctx.getStonefishV63Move, ctx.stonefishV62ResetSearch],
    ['v6.4', ctx.getStonefishV64Move, ctx.stonefishV64ResetSearch]
  ]) {
    reset?.();
    const test = new ctx.Chess(fen);
    const m = choose(test, { depth: 4, nodes: 32768, requireFullDepth: true });
    assert.equal(test.fen(), fen, label + ' mutated root');
    assert.ok(m && mates.includes(m.from + m.to + (m.promotion || '')), label + ' missed ' + name + ': ' + JSON.stringify(m));
    console.log(JSON.stringify({ type: 'mate-in-one', label, name, move: m.from + m.to + (m.promotion || '') }));
  }
}
console.log('Mate-in-one smoke passed for both engines.');


// v6.4 must not consult the legacy solver even though it is loaded for
// v6.3. Poison it after baseline testing and exercise the real default
// entrypoint on endings that previously used pre-solved move selection.
const oldEndings=ctx.stonefishZeroEndings;
let oracleCalls=0;
ctx.stonefishZeroEndings=new Proxy({},{
  get(_target,key){oracleCalls++;throw Error('v6.4 consulted legacy endgame oracle: '+String(key));}
});
try{
  for(const [name,fen] of [
    ['king and pawn','7k/8/4K3/4P3/8/8/8/8 w - - 0 1'],
    ['king and rook','8/8/8/8/8/2K5/7R/k7 w - - 0 1'],
    ['king and queen','7k/8/8/8/8/8/5K2/3Q4 w - - 0 1'],
    ['wrong-color bishop and rook pawn','k7/P7/2K5/8/8/8/8/2B5 w - - 0 1'],
    ['ordinary opening','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1']
  ]){
    const game=new ctx.Chess(fen);
    assert.ok(game.fastMoves().length>1,name+' must have a choice of moves');
    const history=JSON.stringify([...game.positionCounts]);
    const move=ctx.getStonefishV64Move(game);
    const stats=ctx.SF64_LAST_SEARCH;
    assert.equal(game.fen(),fen,name+' root mutated');
    assert.equal(JSON.stringify([...game.positionCounts]),history,name+' history mutated');
    assert.ok(stats&&stats.nodes>1&&stats.depth>=1,name+' did not perform live search');
    assert.ok(!stats.specialMove,name+' bypassed live search');
    assert.ok(move&&game.move(move),name+' returned illegal move');
    console.log(JSON.stringify({type:'live-search-only',name,nodes:stats.nodes,depth:stats.depth,move:move.from+move.to+(move.promotion||'')}));
  }
  assert.equal(oracleCalls,0);
}finally{ctx.stonefishZeroEndings=oldEndings;}
console.log('v6.4 live-search-only regression passed: five positions, zero legacy solver calls.');
