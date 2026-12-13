'use strict';
const fs=require('node:fs');
const source=fs.readFileSync('models/dev/v6_7_h_learned.js','utf8');
for(const [name,divisor,scale] of [['steady',1.76,0.75],['focus',1.80,0.78],['drive',1.74,0.79]]){
 let code=source;
 function edit(a,b){
  if(code.split(a).length!==2)throw Error(a);
  code=code.replace(a,b);
 }
 // Preserve the first four moves and all shallow reductions.
 edit('Math.log(m)) / 1.92','Math.log(m)) / (m<5 || d<5 ? 1.92 : '+divisor+')');
 edit('let verifiedEvasion = false',`let stableExit=false, savedSweep=false, retriesAtLastDepth=0;
      let verifiedEvasion = false`);
 edit('startingDepth, verifiedEvasion,','startingDepth, stableExit, savedSweep, verifiedEvasion,');
 // A soft work goal, not a hard deadline. If a move just changed or a
 // search failed low, keep H's entire normal allowance to resolve it.
 edit('const quietEnding =',`const retried=aspirationResearches!==retriesAtLastDepth;
        retriesAtLastDepth=aspirationResearches;
        const full=lastFullDepth===completedDepth && lastFullDepth>=12;
        const risky=race || recurring || rootInCheck || exposed;
        const budget=${scale}*(decisive?115:risky?580:developing?360:material.endgame?290:410);
        const minDepth=decisive?13:race?20:recurring?19:contested?16:material.endgame?17:15;
        const settled=natural && full && !retried && !unsettled && !replyFailures &&
          lastFullDepth>=minDepth && completedRootRun>=3 && game.halfmove<90 &&
          Math.abs(prevScore-prevPrevScore)<=(decisive?38:16) &&
          Math.abs(prevScore)<MATE_BOUND && prevScore!==-contempt;
        if(settled && elapsed>=budget*0.38 && elapsed+forecastMs>budget &&
            !recurring && !race && !rootInCheck && memI32[rootMoveBase]===bestMove){
          if(decisive || (completedRootRun>=5 && !contested && !sharp && secondBestGap>=35)){
            stableExit=convergenceExit=true;
            break;
          }
          // Challenge the leader beyond the last completed full sweep.
          // An interrupted challenge never certifies the move.
          if(replyChecks===0 && depth+1<=targetDepth && searchDeadline-now>70){
            const floor=prevScore-(contested?14:20);
            const cap=Math.min(hardNodeLimit,curNodes+Math.floor(Math.min(150,(searchDeadline-now)*0.25)*estNodesPerMs));
            replyChecks++;
            const bound=W.evalCandidate(0,depth,-floor,1-floor,cap);
            if(W.getNodeCount()<cap && performance.now()<searchDeadline && Math.abs(bound)<INF){
              if(bound>=floor){
                verifiedLeaderDepth=depth+1;
                stableExit=convergenceExit=true;
                break;
              }
              replyFailures++;
              unstableUntil=Math.max(unstableUntil,depth+1);
            }
          }
        }
        const quietEnding =`);
 edit('const curAfterProbe = performance.now();',`const curAfterProbe = performance.now();
        // Avoid starting an expensive sweep when the previous iteration
        // was complete and stable. Keep searching through tactical changes.
        if(natural && full && !unsettled && !replyFailures && !retried &&
           lastFullDepth>=minDepth-1 && completedRootRun>=2 &&
           Math.abs(prevScore-prevPrevScore)<=25 && game.halfmove<90 &&
           curAfterProbe-startTime>=budget && !recurring &&
           (!race || lastFullDepth>=21) && prevScore!==-contempt){
          savedSweep=convergenceExit=true;
          break;
        }`);
 // Keep repetition checking, including its two-depth escape proof. Let
 // the search reach it before the last sweep has consumed the allowance.
 edit('if (full < floor) continue;', 'if (full < floor || !ready()) continue;');
 edit('curAfterProbe-startTime>=budget && !recurring &&','curAfterProbe-startTime>=budget && (!recurring || (lastFullDepth>=19 && completedRootRun>=4)) &&');
 edit('const budget = Math.floor((searchDeadline - performance.now()) * estNodesPerMs * 0.65);',
      'const budget = Math.floor(Math.min(240,(searchDeadline-performance.now())*0.65)*estNodesPerMs);');
 // Spend more on unresolved tactics than on stable roots. If the leader
 // keeps changing, preserve time for at least one recovery sweep.
 edit('const fullMaxTimeMs = baseTimeMs *', `const allowance=natural ? (race?0.75:rootInCheck?0.55:exposed?0.61:0.48) : 1;
      const fullMaxTimeMs = baseTimeMs * allowance *`);
 // Lean on the extra search depth only when material and scores are close.
 if(name==='steady')edit('exposed?0.61:0.48','exposed?0.66:0.52');
 if(name==='focus')edit('exposed?0.61:0.48','exposed?0.63:0.51');
 edit('lastFullDepth>=minDepth-1 && completedRootRun>=2', 'lastFullDepth>=minDepth && completedRootRun>=3');
 edit('Math.abs(prevScore-prevPrevScore)<=25 && game.halfmove<90', 'Math.abs(prevScore-prevPrevScore)<=15 && game.halfmove<90');
 edit('const minDepth=decisive?13:race?20:recurring?19:contested?16:material.endgame?17:15;',
      'const minDepth=decisive?13:race?20:recurring?19:contested?16:material.endgame?16:15;');
 if(name!=='drive')edit('recurring?19:contested?16:material.endgame?16:15;', 'recurring?19:contested?16:material.endgame?16:Math.abs(prevScore)<150?16:15;');
 code=code.replaceAll('ultra-v67-h-learned','ultra-v67-k-'+name).replace('v6.7 H learned','v6.7 K '+name);
 fs.writeFileSync(name+'.js',code);
}
