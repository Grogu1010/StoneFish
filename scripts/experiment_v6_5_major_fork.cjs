'use strict';
// Detect a legal knight reply attacking a newly moved major piece and
// another valuable piece. This is a tactical warning, not a proof of loss:
// a knight can be captured, pinned later, or counterattacked.
const fs=require('node:fs'),assert=require('node:assert/strict');
function majorForkRisk(game, packed) {
  const raw=game.fastMoves().find(m=>(m.from|(m.to<<6)|((m.promotion||0)<<18))===(packed&(4095|(7<<18))));
  if(!raw || (raw.piece!==4&&raw.piece!==5) || raw.captured || raw.promotion) return false;
  const us=game.side, target=raw.to;
  if(!game.boardState.includes(-2*us)) return false;
  game._applyRaw(raw,false);
  try {
    for(const reply of game.fastMoves()) {
      if(reply.piece!==2) continue;
      const df=Math.abs((reply.to&7)-(target&7)),dr=Math.abs((reply.to>>3)-(target>>3));
      if(df*dr!==2) continue;
      // Legal reply may create a fork even if the knight can be captured:
      // a recapture may expose a line attack on the relocated major piece.
      game._applyRaw(reply,false);
      try {
        for(let sq=0;sq<64;sq++) {
          if(sq===target || game.boardState[sq]*us<3) continue;
          const x=Math.abs((reply.to&7)-(sq&7)),y=Math.abs((reply.to>>3)-(sq>>3));
          if(x*y===2) return true;
        }
      } finally {game._undoRaw();}
    }
    return false;
  } finally {game._undoRaw();}
}
function build(input,output) {
  let s=fs.readFileSync(input,'utf8');
  function patch(a,b){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b)}
  patch('  const M_BOARD = 0x0000;',majorForkRisk.toString()+'\n  const M_BOARD = 0x0000;');
  patch('      for (let depth = startingDepth; depth <= targetDepth; depth += 1) {',
    '      const forkCache = new Map(); let forkVetoes=0;\n      const forkWarning = () => {\n        if (!forkCache.has(bestMove)) forkCache.set(bestMove,majorForkRisk(game,bestMove));\n        const risk=forkCache.get(bestMove); if(risk)forkVetoes++; return risk;\n      };\n      for (let depth = startingDepth; depth <= targetDepth; depth += 1) {');
  patch('&& rootLen <= 48) {','&& rootLen <= 48 && !forkWarning()) {');
  patch('if (confident && elapsed >= targetBudget * 0.32', 'if (confident && elapsed >= targetBudget * 0.32');
  patch('elapsed + forecast > targetBudget * 1.12)) {','elapsed + forecast > targetBudget * 1.12) && !forkWarning()) {');
  patch('&& rootLen <= 3\n          && memI32[rootMoveBase] === bestMove) {',
    '&& rootLen <= 3\n          && memI32[rootMoveBase] === bestMove && !forkWarning()) {');
  patch('        sharpContext: sharp,','        forkVetoes,\n        sharpContext: sharp,');
  fs.writeFileSync(output,s);
}
function check() {
  const vm=require('node:vm');
  const Chess=vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
  const {fixtures}=require('../benchmarks/v6_5_exposed_oracle.json');
  const f=fixtures[20],g=new Chess();
  for(const u of (f.opening+' '+f.moves).trim().split(/\s+/))assert.ok(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
  const before=JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
  const pack=m=>m.from|(m.to<<6)|((m.promotion||0)<<18);
  const raw=u=>g.fastMoves().find(m=>g._alg(m.from)+g._alg(m.to)===u);
  assert.equal(majorForkRisk(g,pack(raw(f.played))),true);
  assert.equal(majorForkRisk(g,pack(raw('b4b1'))),false);
  for(const m of g.fastMoves())majorForkRisk(g,pack(m));
  assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
  const opening=new Chess();
  for(const m of opening.fastMoves())assert.equal(majorForkRisk(opening,pack(m)),false);
  console.log('MajorFork risk and restoration contract passed.');
}
module.exports={majorForkRisk};
if(require.main===module) {
  if(process.argv[2]==='--check')check();
  else build(process.argv[2],process.argv[3]);
}
