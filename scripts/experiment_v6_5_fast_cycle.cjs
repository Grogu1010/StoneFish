'use strict';
// Exact-history shortcut for CycleExit: only reversible replies can revisit
// earlier positions. Precompute whether the root side has a twice-seen
// position with the current castling rights and no en passant target.
const fs = require('node:fs');
const assert = require('node:assert/strict');

function cycleReplyTarget(game) {
  const prefix = game.side === 1 ? 'w|' : 'b|';
  const suffix = '|' + game.castling + '|-1';
  for (const [key, count] of game.positionCounts)
    if (count >= 2 && key.startsWith(prefix) && key.endsWith(suffix)) return true;
  return false;
}

function classifyCycleFast(game, raw, target = cycleReplyTarget(game)) {
  const rights = game.castling;
  game._applyRaw(raw, false);
  try {
    const prior = game.positionCounts.get(game.fastPositionKey()) || 0;
    if (prior >= 2) return {risk: 2};
    const check = game.in_check();
    const replies = game.fastMoves();
    // A pawn move, capture or loss of castling rights is irreversible.
    // A legal repeated reply cannot create a new en passant target.
    if (target && game.halfmove !== 0 && game.castling === rights) {
      for (const reply of replies) {
        if (reply.piece === 1 || game.boardState[reply.to] !== 0) continue;
        game._applyRaw(reply, false);
        try {
          if (game.castling === rights &&
              (game.positionCounts.get(game.fastPositionKey()) || 0) >= 2)
            return {risk: 1};
        } finally { game._undoRaw(); }
      }
    }
    return {risk: 0, fresh: !prior, check, replies: replies.length};
  } finally { game._undoRaw(); }
}

function build(input, output) {
  let src = fs.readFileSync(input, 'utf8');
  function patch(anchor, replacement) {
    assert.equal(src.split(anchor).length, 2, anchor);
    src = src.replace(anchor, () => replacement);
  }
  const first = src.indexOf('function classifyCycle(game, raw) {');
  const last = src.indexOf('function cycleExit(', first);
  assert.ok(first >= 0 && last > first);
  src = src.slice(0, first) + cycleReplyTarget.toString() + '\n' +
    classifyCycleFast.toString() + '\n' + src.slice(last);
  patch('const leader = classifyCycle(game, raw(best));',
    'const target = cycleReplyTarget(game);\n  const leader = classifyCycleFast(game, raw(best), target);');
  patch('const info = classifyCycle(game, move);',
    'const info = classifyCycleFast(game, move, target);');
  fs.writeFileSync(output, src);
}

function check() {
  const vm = require('node:vm');
  const {classifyCycle} = require('./experiment_v6_5_cycle_exit.cjs');
  const {fixtures} = require('../benchmarks/v6_5_cycle_exit.json');
  const Chess = vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
  let checks = 0, risk1 = 0, risk2 = 0, noTarget = 0;
  const roots = [];
  const play = (g,u) => assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}),u);
  function inspect(g) {
    const snapshot = () => JSON.stringify([g.fen(), [...g.positionCounts], g.historyStack]);
    const before = snapshot(), target = cycleReplyTarget(g);
    const moves = g.fastMoves();
    if (!target) noTarget++;
    for (const raw of moves) {
      const expected = classifyCycle(g,raw);
      const actual = classifyCycleFast(g,raw,target);
      assert.deepEqual(actual,expected);
      assert.equal(snapshot(),before);
      checks++;
      if (actual.risk === 1) risk1++;
      if (actual.risk === 2) risk2++;
    }
    roots.push({g,moves,target});
  }
  for (let n=0;n<=7;n++) {
    const g=new Chess();
    const cycle=['g1f3','g8f6','f3g1','f6g8'];
    for(let i=0;i<n;i++) play(g,cycle[i%4]);
    inspect(g);
  }
  for (const f of fixtures) {
    const g = new Chess();
    f.opening.split(' ').forEach(u=>play(g,u));
    const moves=f.moves.split(' ').filter(Boolean);
    // Test a final root and one earlier root from each full history.
    const early = new Chess();
    f.opening.split(' ').forEach(u=>play(early,u));
    moves.slice(0, Math.floor(moves.length/2)).forEach(u=>play(early,u));
    inspect(early);
    moves.forEach(u=>play(g,u));
    inspect(g);
  }
  assert.ok(risk1>0 && risk2>0 && noTarget>0);
  function measure(fast) {
    const start=performance.now();
    for(let j=0;j<8;j++) for(const {g,moves,target} of roots)
      for(const raw of moves) fast ? classifyCycleFast(g,raw,target) : classifyCycle(g,raw);
    return performance.now()-start;
  }
  measure(false);measure(true);
  const old=[],next=[];
  for(let j=0;j<3;j++) {
    if(j%2) {next.push(measure(true));old.push(measure(false));}
    else {old.push(measure(false));next.push(measure(true));}
  }
  const sum=a=>a.reduce((x,y)=>x+y,0);
  console.log(JSON.stringify({checks,roots:roots.length,risk1,risk2,noTarget,oldMs:old,newMs:next,
    classifierSpeedup:sum(old)/sum(next)}));
}
module.exports = {classifyCycleFast,cycleReplyTarget};
if (require.main === module) {
  if(process.argv[2]==='--check') check();
  else build(process.argv[2],process.argv[3]);
}
