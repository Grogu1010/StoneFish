'use strict';
// Apply after FastCycle. An immediate/next-reply draw has a known ceiling.
// At a strong root, try a fresh, clearly better continuation before the
// ordinary iteration spends the entire remaining budget. Keep all clocks,
// legal moves, fixed-work behavior and losing-side draw policy unchanged.
const fs = require('node:fs');
const assert = require('node:assert/strict');

function shouldReviewCycle(state) {
  return state.adaptive && !state.explicitDepth && !state.rootInCheck
    && state.halfmove >= 6 && state.staticScore >= 100
    && state.depth >= 12 && state.completedDepth === state.depth
    && state.score >= -50 && Math.abs(state.score) < state.mateBound
    && state.remaining >= 100 && state.hasHistory && !state.attempted;
}

function reserveCycle(game, moves, best, depth, classify, probe, ready) {
  const legal = new Map(game.fastMoves().map(m =>
    [m.from | (m.to << 6) | ((m.promotion || 0) << 18), m]));
  const raw = m => legal.get(m & (4095 | (7 << 18)));
  const leader = classify(game, raw(best));
  if (leader.risk !== 1 && leader.risk !== 2) return null;
  const floor = 100;
  for (let i = 0; i < moves.length && ready(); i++) {
    if (moves[i] === best) continue;
    const info = classify(game, raw(moves[i]));
    if (info.risk || !info.fresh || !info.replies || !ready()) continue;
    if (probe(i, depth - 1, floor) < floor || !ready()) continue;
    const score = probe(i, depth, floor);
    if (score >= floor && ready())
      return {move: moves[i], score, depth, risk: leader.risk, check: info.check};
  }
  return null;
}

function build(input, output) {
  let src = fs.readFileSync(input,'utf8');
  function patch(anchor,replacement) {
    assert.equal(src.split(anchor).length,2,anchor);
    src=src.replace(anchor,()=>replacement);
  }
  patch('function cycleExit(', shouldReviewCycle.toString()+'\n'+reserveCycle.toString()+'\nfunction cycleExit(');
  patch('      for (let depth = startingDepth; depth <= targetDepth; depth += 1) {',
    '      let reserveAttempted = false, reserveEscape = null, reserveNodes = 0;\n      for (let depth = startingDepth; depth <= targetDepth; depth += 1) {');
  patch('        const elapsed = now - startTime;', `        const elapsed = now - startTime;
        if (shouldReviewCycle({adaptive, explicitDepth: options.depth !== undefined, rootInCheck,
          halfmove: game.halfmove, staticScore, depth: lastFullDepth, completedDepth,
          score: prevScore, mateBound: MATE_BOUND, remaining: searchDeadline - now,
          hasHistory: cycleReplyTarget(game) || [...game.positionCounts].some(([key,count]) =>
            count >= 2 && key.charAt(0) !== (game.side === 1 ? 'w' : 'b')),
          attempted: reserveAttempted})) {
          const moves = Array.from(memI32.subarray(rootMoveBase, rootMoveBase + rootLen));
          const target = cycleReplyTarget(game);
          const classify = (g,m) => classifyCycleFast(g,m,target);
          const leader = game.fastMoves().find(m => (m.from | (m.to << 6) | ((m.promotion || 0) << 18))
            === (bestMove & (4095 | (7 << 18))));
          if (leader && classify(game,leader).risk) {
            reserveAttempted = true;
            const before = W.getNodeCount();
            const limit = Math.min(hardNodeLimit, before + Math.floor(
              Math.min((searchDeadline-now)*0.32, fullMaxTimeMs*0.18) * estNodesPerMs));
            const deadline = Math.min(searchDeadline-10, now + (searchDeadline-now)*0.32);
            reserveEscape = reserveCycle(game,moves,bestMove,lastFullDepth,classify,
              (i,d,floor) => W.evalCandidate(i,d-1,-INF,1-floor,limit),
              () => W.getNodeCount() < limit && performance.now() < deadline);
            reserveNodes += W.getNodeCount()-before;
            if (reserveEscape) {
              bestMove = reserveEscape.move;
              prevScore = reserveEscape.score;
              verifiedLeaderDepth = verifiedRootDepth = verifiedRivals = 0;
              convergenceExit = true;
              break;
            }
          }
        }`);
  patch('      let escape = null;', '      let escape = reserveEscape;');
  patch('      if (adaptive && options.depth === undefined && game.halfmove >= 3',
    '      if (!reserveEscape && adaptive && options.depth === undefined && game.halfmove >= 3');
  patch('        escape,\n        sharpContext: sharp,','        escape, reserveAttempted, reserveNodes, reserveEscape,\n        sharpContext: sharp,');
  fs.writeFileSync(output,src);
}

function check() {
  const vm=require('node:vm');
  const {classifyCycleFast}=require('./experiment_v6_5_fast_cycle.cjs');
  const Chess=vm.runInNewContext(fs.readFileSync(require.resolve('../StonefishChess.js'),'utf8')+'\nChess');
  const base={adaptive:true,explicitDepth:false,rootInCheck:false,halfmove:6,staticScore:100,
    depth:12,completedDepth:12,score:12,mateBound:29000,remaining:100,hasHistory:true,attempted:false};
  assert.ok(shouldReviewCycle(base));
  for(const change of [{adaptive:false},{explicitDepth:true},{rootInCheck:true},{halfmove:5},
    {staticScore:-200},{depth:11,completedDepth:11},{completedDepth:13},{score:-51},{score:29900},
    {remaining:99},{hasHistory:false},{attempted:true}])
    assert.ok(!shouldReviewCycle({...base,...change}),JSON.stringify(change));
  for(const n of [3,6,7]) {
    const g=new Chess(),cycle=['g1f3','g8f6','f3g1','f6g8'];
    for(let i=0;i<n;i++) {
      const u=cycle[i%4]; assert.ok(g.move({from:u.slice(0,2),to:u.slice(2)}));
    }
    const pack=m=>m.from|(m.to<<6);
    const raw=u=>g.fastMoves().find(m=>g._alg(m.from)+g._alg(m.to)===u);
    const moves=[pack(raw(cycle[n%4])),pack(raw(g.side===1?'e2e4':'e7e5'))];
    const before=JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]);
    const tryWith=(probe,ready=()=>true)=>reserveCycle(g,moves,moves[0],12,classifyCycleFast,probe,ready);
    assert.equal(tryWith(()=>99),null);
    assert.equal(tryWith((i,d)=>d===12?99:100),null);
    assert.equal(tryWith(()=>100,()=>false),null);
    if(n===3) assert.equal(tryWith(()=>100),null);
    else {
      const depths=[];
      const result=tryWith((i,d,floor)=>{assert.equal(floor,100);depths.push(d);return 100;});
      assert.equal(result.move,moves[1]);assert.deepEqual(depths,[11,12]);
    }
    assert.equal(JSON.stringify([g.fen(),[...g.positionCounts],g.historyStack]),before);
  }
  console.log('CycleReserve gate, two-depth floor, legal history and restoration checks passed.');
}
module.exports={shouldReviewCycle,reserveCycle};
if(require.main===module) {
  if(process.argv[2]==='--check') check();
  else build(process.argv[2],process.argv[3]);
}
