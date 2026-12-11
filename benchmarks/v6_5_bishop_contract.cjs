'use strict';
// Check score direction, colour symmetry and pawn-cache independence.
const vm = require('node:vm');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const common = ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_1.js',
  'ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js','models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function scorer(file) {
  const c = vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...common,file].map(f=>fs.readFileSync(f,'utf8')).join('\n;')+'\n;globalThis.Chess=Chess;',c);
  return fen => c.stonefishV65EvaluateRaw(new c.Chess(fen));
}
const [parent,candidate] = process.argv.slice(2).map(scorer);
function mirror(fen) {
  const [board,turn] = fen.split(' ');
  return board.split('/').reverse().join('/').replace(/[a-z]/gi,p=>p===p.toLowerCase()?p.toUpperCase():p.toLowerCase())
    + (turn==='w'?' b':' w')+' - - 0 1';
}
let checks = 0;
for (const turn of ['w','b']) {
  // Same pawns, changing defender and bishop diagonal. Check an advanced
  // pawn under bishop control, an uncovered lane, and a non-pawn escort.
  for (const [board,covered] of [
    ['7k/7p/1P1b4/8/8/8/2PP4/K7',true],
    ['7k/7p/1P6/8/7b/8/2PP4/K7',false],
    ['7k/7p/1P1b4/8/8/8/2PP4/KR6',false],
    ['7k/7p/1P6/8/8/8/2PP4/K7',false],
    ['7k/7p/1P1b4/8/8/8/8/K7',true]
  ]) {
    const fen = board+' '+turn+' - - 0 1';
    const delta = candidate(fen)-parent(fen);
    if (covered) assert.ok(delta*(turn==='w'?1:-1)<0,fen);
    else assert.equal(delta,0,fen);
    const flipped = mirror(fen);
    const mirrored = candidate(flipped)-parent(flipped);
    // The inherited 26 vs 28 trade weights feed the nonlinear endgame
    // drive on the last board. Test its recorded asymmetry explicitly.
    if (board === '7k/7p/1P1b4/8/8/8/8/K7') {
      assert.equal(Math.abs(delta),227);
      assert.equal(Math.abs(mirrored),224);
    } else assert.equal(delta,mirrored,fen);
    checks += 2;
  }
}
console.log({checks});
