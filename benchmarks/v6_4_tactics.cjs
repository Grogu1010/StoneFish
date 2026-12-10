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

if(process.env.STONEFISH_V64_NATIVE_ENDGAMES==='1'){
  for(const fen of [
    '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
    '8/8/8/8/8/2K5/7R/k7 b - - 0 1',
    'k7/P7/2K5/8/8/8/8/8 w - - 0 1',
    '8/8/8/8/3p4/3k4/8/K7 b - - 0 1',
    'k7/2P5/1K6/8/8/8/8/8 w - - 0 1'
  ]){
    const game=new ctx.Chess(fen);
    const history=JSON.stringify([...game.positionCounts]);
    const move=ctx.getStonefishV64Move(game);
    assert.equal(game.fen(),fen,'Native tablebase changed root position');
    assert.equal(JSON.stringify([...game.positionCounts]),history,'Native tablebase changed repetition history');
    assert.equal(ctx.SF64_LAST_SEARCH?.strategy,'native three-piece tablebase');
    // Both implementations use the same distance-to-mate ranking and
    // deterministic legal move ordering. Compare the actual chosen move.
    const old=ctx.stonefishZeroEndings.probeEnding(game,ctx.stonefishZeroEndings.inspectMaterial(game));
    assert.ok(old?.move&&move,'Missing exact endgame move');
    assert.equal(move.from+move.to+(move.promotion||''),old.move.from+old.move.to+(old.move.promotion||''),'Native/JS endgame choice differs: '+fen);
    assert.ok(game.move(move),'Native tablebase returned illegal move');
  }
  console.log('Native root endgame choices match existing solver; repetition history restored.');
}
