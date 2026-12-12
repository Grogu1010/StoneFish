'use strict';
// Diagnostic only. Never include continuations in the opening-suite score.
// Run from repository root with the original and scaled RazorRescue models.
// Optional third argument specifies the number of plies to rewind.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const fixture = require('./v6_5_rook_minor.json');
const [parent, candidate, rewind] = process.argv.slice(2);
const files = ['StonefishChess.js','ARMX/ARMX-preview.js','ARMX/ARMX.js',
  'ARMX/ARMX_1_1.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_5_Ultra.js',
  'models/v6_2.js','models/v6_2_zero.js','models/v6_4.js'];
function engine(model) {
  const c = vm.createContext({performance,console,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout});
  vm.runInContext([...files,model].map(f => fs.readFileSync(f,'utf8')).join('\n;') +
    '\n;globalThis.Chess=Chess;', c);
  return c;
}

function checkScale() {
  const engines = [engine(parent),engine(candidate)];
  for (const [placement,scaled] of [
    ['8/1N4k1/8/7R/2K5/8/3r4/8',true],
    ['8/1B4k1/8/7R/2K5/8/3r4/8',true],
    ['8/1b4k1/8/7R/2K5/8/3r4/8',true],
    ['8/1n4k1/8/7R/2K5/8/3r4/8',true],
    ['8/1N4k1/8/7R/2K5/8/3rP3/8',false],
    ['8/1N4k1/8/7R/2K5/8/8/8',false],
    ['8/1N4k1/8/7R/2K5/8/3b4/8',false]
  ]) {
    for (const side of ['w','b']) {
      const fen = placement+' '+side+' - - 0 1';
      const [a,b] = engines.map(c => c.stonefishV65EvaluateRaw(new c.Chess(fen)));
      if (scaled) assert.ok(Math.abs(b) < Math.abs(a)/3,fen);
      else assert.equal(b,a,fen);
    }
  }
  console.log(JSON.stringify({scaleCases:14,passed:true}));
}

function position(white,back) {
  const game = new white.Chess();
  const play = u => assert.ok(game.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  fixture.opening.split(' ').forEach(play);
  game.armxObservationStartPly = game.historyStack.length;
  fixture.moves.split(' ').forEach(play);
  assert.equal(game.fen(),fixture.fen);
  assert.ok(Number.isInteger(back) && back >= 0 && back % 2 === 0 && back < fixture.moves.split(' ').length);
  for (let i=0;i<back;i++) game.undo();
  return game;
}

function finish(model,back) {
  const white = engine(model), black = engine(model);
  const game = position(white,back);
  const moves = [];
  while (!game.game_over() && moves.length < 240) {
    const before = game.fen();
    const m = game.side === 1 ? white.getStonefishV65Move(game) : black.getStonefishV64Move(game);
    assert.equal(game.fen(),before);
    assert.ok(game.move(m));
    moves.push(m.from+m.to+(m.promotion||''));
  }
  const result = game.in_checkmate() ? (game.side === 1 ? 'loss' : 'win') :
    game.game_over() ? 'draw' : 'incomplete';
  console.log(JSON.stringify({model,back,result,moves,finalFen:game.fen()}));
}
checkScale();
position(engine(parent),0);
if (rewind !== undefined) for (const model of [parent,candidate]) finish(model,Number(rewind));

// Replay the saved lines independently of the clock. These are evidence
// from one run, never supplied as search hints or required engine moves.
for (const line of fixture.continuations) {
  const game = position(engine(parent),line.back);
  const plies = line.moves.split(' ');
  for (const u of plies) {
    assert.ok(!game.game_over());
    assert.ok(game.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  }
  assert.equal(game.fen(),line.finalFen);
  assert.ok(game.game_over());
  assert.equal(game.in_checkmate() ? (game.side === 1 ? 'loss' : 'win') : 'draw',line.result);
  console.log(JSON.stringify({verified:line.model,back:line.back,plies:plies.length,result:line.result}));
}
