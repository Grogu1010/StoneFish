'use strict';
module.exports=function search(add){
 const change=(a,b)=>s=>{
  if(s.split(a).length!==2)throw Error('Ambiguous anchor '+a);
  return s.replace(a,b);
 };
 const before=(a,b)=>change(a,b+'\n        '+a);
 function test(name,desc,...ops){add(name,desc,'search',s=>ops.reduce((v,f)=>f(v),s))}
 const after='if (reducedRoot) reducedRootDepth = depth;';
 const loop='const curNodes = W.getNodeCount();';
 const win='alpha = prevScore - delta;';
 const enter='const startTime = performance.now();';
 const set='W.setContempt(contempt | 0);';
 test('Momentum','Predict the next aspiration window from the last signed score change.',
 change('alpha = prevScore - delta;\n          beta = prevScore + delta;',`const centre=prevScore+Math.max(-20,Math.min(20,Math.trunc((prevScore-prevPrevScore)/2)));
          alpha=centre-delta; beta=centre+delta;`));
 test('WideRetry','Use a full window as soon as either side of a narrow search fails.',
 change('alpha = delta >= 160 || (adaptive && aspirationFailures >= 2) ? -INF : Math.max(-INF, lower);','alpha=-INF;beta=INF;'),
 change('beta = delta >= 160 || (adaptive && aspirationFailures >= 2) ? INF : Math.min(INF, upper);','alpha=-INF;beta=INF;'));
 test('Volatility','Track a running estimate of score noise to size aspiration windows.',
 before(enter,'let noise=30;'),
 before(after,'noise=0.68*noise+0.32*Math.min(180,Math.abs(prevScore-prevPrevScore));'),
 before(win,'if(natural && depth>=8)delta=Math.max(16,Math.round(2*noise+8));'));
 test('Trust','Allow selective root search only on alternating depths and back it with regular full sweeps.',
 change('const reducedRoot = !uncertain && rootGuard && lastFullDepth >= 10;',
 'const reducedRoot = natural && rootGuard && !rootInCheck && !race && !unsettled && depth%2===0 && lastFullDepth>=11 && completedRootRun>=2 && Math.abs(prevScore-prevPrevScore)<25;'));
 test('FullBoard','Disable selective root and partial-depth replacements and insist on a completed iteration.',
 change('const reducedRoot = !uncertain && rootGuard && lastFullDepth >= 10;','const reducedRoot=false;'),
 change('const salvagePartial = options.salvagePartial !== false;','const salvagePartial=false;'));
 test('Disputed','Reopen defensive lines when the shallow evaluation and the principal variation have opposing signs.',
 before(after,`if(natural && depth>=11 && depth<18 && Math.abs(prevScore)<200 && prevScore*staticScore<0 &&
          Math.abs(prevScore-staticScore)>100)unstableUntil=Math.max(unstableUntil,depth+2);`));
 test('Scarcity','Protect every late alternative in endings with very few legal moves.',
 before(loop,`if(natural && material.endgame && rootLen<=8 && !critical)
          memU8.set(carefulLMR,M_LMR_TABLE);`),
 change('const verifyLead = checkingStable ||','const verifyLead = (natural && rootLen<=8 && material.endgame && lastFullDepth<23) || checkingStable ||'));
 test('Elastic','Adapt late move reductions to search growth instead of using one static schedule.',
 before('const carefulLMR=normalLMR.slice();',`const aggressive=normalLMR.slice();
    for(let d=5;d<32;d++)for(let m=8;m<64;m++)aggressive[(d<<6)|m]=(0.85+Math.log(d)*Math.log(m)/1.48)|0;`),
 before(loop,`if(natural && !critical && depth>=8)memU8.set(
          previousGrowth>3.6 && completedRootRun>=3 && depth>unstableUntil ? aggressive :
          previousGrowth<1.8 || depth<=unstableUntil ? carefulLMR : normalLMR,M_LMR_TABLE);`));
 test('ColdStart','Rebuild the principal variation from depth one even with a deep transposition hint.',
 change('const startingDepth = Math.min(targetDepth, Math.max(1, Math.min(natural && !race && !rootInCheck ? 9 : 6, rootHint - 3)));','const startingDepth=1;'));
 test('Deadlock','Use the halfmove clock to increase urgency when an advantage is at risk of expiring.',
 before(set,`if(natural && game.halfmove>25 && staticScore>45)
        contempt=Math.min(90,15+game.halfmove);`),
 change('const verifyLead = checkingStable ||','const verifyLead = (natural && game.halfmove>=44 && prevScore>40 && lastFullDepth<24) || checkingStable ||'));
 test('MaterialOdds','Set draw value by the imbalance between pieces and pawns in asymmetric trades.',
 before(set,`if(natural){
        let pawns=0,pieces=0;
        for(const p of game.boardState){
          pawns+=Math.abs(p)===1?p*game.side:0;
          pieces+=Math.sign(p)*game.side*[0,0,3,3,5,9,0][Math.abs(p)];
        }
        if(pawns*pieces<0)contempt=Math.max(-35,Math.min(35,9*pieces+5*pawns));
        else contempt=staticScore>100?20:staticScore< -100?-20:0;
      }`));
 test('LateLeader','Require another full root sweep after the preferred move changes late.',
 before(enter,'let extendedSwitch=false;'),
 before(after,`if(natural && !extendedSwitch && !race && depth>=13 && depth<19 &&
          bestMove!==prevBestMove && Math.abs(prevScore)<180){
          extendedSwitch=true;unstableUntil=depth+2;
          fullMaxTimeMs+=Math.min(240,fullMaxTimeMs*0.4);
          maxTimeMs=fullMaxTimeMs;searchDeadline=startTime+maxTimeMs;
        }`));
 test('Recheck','Challenge an apparent advantage with a deeper narrow search before accepting it.',
 before(enter,'let challenged=false;'),
 before(loop,`if(natural && !challenged && !race && lastFullDepth>=13 && completedRootRun>=3 &&
          prevScore>60 && prevScore<285 && memI32[rootMoveBase]===bestMove &&
          searchDeadline-performance.now()>100){
          challenged=true;
          const threshold=prevScore-38,cap=Math.min(hardNodeLimit,W.getNodeCount()+Math.floor(estNodesPerMs*65));
          const bound=W.evalCandidate(0,depth+1,-threshold,1-threshold,cap);
          if(W.getNodeCount()<cap && performance.now()<searchDeadline && bound<threshold){
            unstableUntil=depth+2;replyFailures++;
          }
        }`));
 test('RootShare','Track how much of each completed search was spent after a leader switch and resist early exits after costly changes.',
 before(enter,'let switchWork=0,totalWork=0;'),
 before(after,`totalWork+=iterationWork;
        if(bestMove!==prevBestMove)switchWork+=iterationWork;
        if(natural && depth>=10 && switchWork>totalWork*0.24 && Math.abs(prevScore)<240)
          unstableUntil=Math.max(unstableUntil,depth+2);`));
 test('Recapture','Protect all replies after a sequence of captures or an exchange on the same square.',
 before(enter,`const recent=game.historyStack.slice(-2).map(x=>x.move);
      const exchange=natural && recent.length===2 && recent[1]?.captured &&
        (recent[0]?.captured || recent[0]?.to===recent[1]?.to);`),
 before(loop,'if(exchange && !critical)memU8.set(carefulLMR,M_LMR_TABLE);'),
 change('const verifyLead = checkingStable ||','const verifyLead = (exchange && lastFullDepth<18) || checkingStable ||'));
};
